import { hostPayoutAfterRefund, PAYOUT_JOBS, payoutReleaseAt, QUEUES, type PayoutJob, type RefundQuote, type Satang } from '@hongwang/shared';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { and, eq, inArray, lte, sql } from 'drizzle-orm';
import { InjectDb, type Database, type DbOrTx } from '../../database/database.module';
import { hostLedgerEntries, listings, payouts } from '../../database/schema';
import type { BookingRow } from '../bookings/booking-transitions';
import { isStayPayout } from './payouts-core';

export type PayoutRow = typeof payouts.$inferSelect;

const SWEEP_BATCH = 500;

const stayPayout = (bookingId: string) => and(eq(payouts.bookingId, bookingId), isStayPayout(payouts));
/** Fire a little after release_at so the `<= now` guard always matches. */
const SLACK_MS = 2_000;

/**
 * Owner: Payouts module. One payout per paid booking; the signed ledger entries sum to what we owe
 * the host. Every writer is idempotent, so jobs, retries and the sweep can overlap.
 */
@Injectable()
export class PayoutLedger {
  private readonly logger = new Logger(PayoutLedger.name);

  constructor(
    @InjectDb() private readonly db: Database,
    @InjectQueue(QUEUES.payouts) private readonly queue: Queue<PayoutJob>,
  ) {}

  /** In the confirm transaction. Returns the new payout, or null if the booking already has one. */
  async schedule(tx: DbOrTx, b: BookingRow): Promise<PayoutRow | null> {
    const [listing] = await tx.select({ checkInFrom: listings.checkInFrom }).from(listings).where(eq(listings.id, b.listingId)).limit(1);
    const [row] = await tx
      .insert(payouts)
      .values({ bookingId: b.id, hostId: b.hostId, amount: b.hostPayout, releaseAt: payoutReleaseAt(b.checkIn, listing?.checkInFrom ?? '14:00') })
      .onConflictDoNothing({ target: payouts.bookingId, where: isStayPayout(payouts) })
      .returning();
    return row ?? null;
  }

  /** A later month of a monthly stay (rent less 5%), in the transaction that marks it paid. Once per month. */
  async scheduleRent(
    tx: DbOrTx,
    m: { id: string; bookingId: string; hostId: string; amount: Satang; releaseAt: Date },
  ): Promise<PayoutRow | null> {
    if (m.amount <= 0) return null;
    const [row] = await tx
      .insert(payouts)
      .values({ bookingId: m.bookingId, rentPaymentId: m.id, hostId: m.hostId, amount: m.amount, releaseAt: m.releaseAt })
      .onConflictDoNothing({ target: payouts.rentPaymentId })
      .returning();
    return row ?? null;
  }

  /** Damage kept from a monthly stay's deposit (no host fee), in the transaction that settles it. Once per settlement. */
  async scheduleDeposit(
    tx: DbOrTx,
    d: { settlementId: string; bookingId: string; hostId: string; amount: Satang; releaseAt: Date },
  ): Promise<PayoutRow | null> {
    if (d.amount <= 0) return null;
    const [row] = await tx
      .insert(payouts)
      .values({ bookingId: d.bookingId, depositSettlementId: d.settlementId, hostId: d.hostId, amount: d.amount, releaseAt: d.releaseAt })
      .onConflictDoNothing({ target: payouts.depositSettlementId })
      .returning();
    return row ?? null;
  }

  /** After the commit. A failure is logged, not thrown: the sweep releases it anyway. */
  async enqueueRelease(p: Pick<PayoutRow, 'id' | 'releaseAt'>): Promise<void> {
    try {
      await this.queue.add(
        PAYOUT_JOBS.release,
        { payoutId: p.id },
        { jobId: `${PAYOUT_JOBS.release}-${p.id}`, delay: Math.max(0, p.releaseAt.getTime() - Date.now()) + SLACK_MS },
      );
    } catch (err) {
      this.logger.warn({ err, payoutId: p.id }, 'Could not schedule the payout release; the sweep will catch it');
    }
  }

  /** In the cancel transaction, after the booking row is cancelled (and locked). */
  async onCancel(tx: DbOrTx, b: BookingRow, refund: Pick<RefundQuote, 'lines'>, hostPenalty: Satang | null, now: Date): Promise<void> {
    if (hostPenalty) {
      await tx
        .insert(hostLedgerEntries)
        .values({ hostId: b.hostId, kind: 'cancellation_fee', amount: -hostPenalty, bookingId: b.id })
        .onConflictDoNothing();
    }
    // Locked so a release running at the same moment finishes first (or finds it cancelled).
    const [p] = await tx.select().from(payouts).where(stayPayout(b.id)).for('update').limit(1);
    if (!p || p.status === 'cancelled') return;
    const keep = hostPayoutAfterRefund(b, refund);
    if (keep >= p.amount) return;

    const credited = p.status === 'released' || p.status === 'failed' || p.status === 'paid';
    if (credited) {
      await tx
        .insert(hostLedgerEntries)
        .values({ hostId: p.hostId, kind: 'stay_reversal', amount: -(p.amount - keep), bookingId: b.id, payoutId: p.id })
        .onConflictDoNothing();
    }
    // A paid payout stays paid: the host owes the difference, taken from their next payouts.
    if (p.status === 'paid') return;
    await tx
      .update(payouts)
      .set(
        keep === 0
          ? { status: 'cancelled', cancelledAt: now, deducted: 0, updatedAt: now }
          : { amount: keep, deducted: Math.min(p.deducted, keep), updatedAt: now },
      )
      .where(eq(payouts.id, p.id));
  }

  /** A dispute opened: hold a payout that hasn't been sent. Returns the payout as it was, or null. */
  async hold(tx: DbOrTx, bookingId: string, now: Date): Promise<PayoutRow | null> {
    const [p] = await tx.select().from(payouts).where(stayPayout(bookingId)).for('update').limit(1);
    if (!p) return null;
    if (p.status === 'scheduled' || p.status === 'released' || p.status === 'failed') {
      await tx.update(payouts).set({ status: 'on_hold', updatedAt: now }).where(eq(payouts.id, p.id));
    }
    return p;
  }

  /**
   * A dispute was decided: the host keeps `keep` (null: unchanged). Lowers or cancels the payout and,
   * unless another dispute still holds it, puts it back. `releaseId` is set when it's due for release now.
   */
  async settleDispute(
    tx: DbOrTx,
    bookingId: string,
    keep: Satang | null,
    opts: { kind: 'stay_reversal' | 'chargeback'; stillHeld: boolean },
    now: Date,
  ): Promise<{ amount: Satang; releaseId: string | null } | null> {
    const [p] = await tx.select().from(payouts).where(stayPayout(bookingId)).for('update').limit(1);
    if (!p || p.status === 'cancelled') return null;
    const credited = p.releasedAt !== null;
    const amount = keep === null ? p.amount : Math.min(keep, p.amount);
    if (amount < p.amount && credited) {
      await tx
        .insert(hostLedgerEntries)
        .values({ hostId: p.hostId, kind: opts.kind, amount: -(p.amount - amount), bookingId, payoutId: p.id })
        .onConflictDoNothing();
    }
    // Already sent: the host owes the difference, taken from their next payouts.
    if (p.status === 'paid') return { amount, releaseId: null };
    if (amount === 0) {
      await tx.update(payouts).set({ status: 'cancelled', cancelledAt: now, deducted: 0, updatedAt: now }).where(eq(payouts.id, p.id));
      return { amount: 0, releaseId: null };
    }
    const back = opts.stillHeld || p.status !== 'on_hold' ? p.status : credited ? 'released' : 'scheduled';
    await tx
      .update(payouts)
      .set({ status: back, amount, deducted: Math.min(p.deducted, amount), updatedAt: now })
      .where(eq(payouts.id, p.id));
    return { amount, releaseId: back === 'scheduled' && p.releaseAt <= now ? p.id : null };
  }

  /** scheduled -> released once release_at has passed; fees the host owes come off. Idempotent. */
  async release(payoutId: string, now = new Date()): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [p] = await tx
        .select()
        .from(payouts)
        .where(and(eq(payouts.id, payoutId), eq(payouts.status, 'scheduled'), lte(payouts.releaseAt, now)))
        .for('update')
        .limit(1);
      if (!p) return false;
      // One release per host at a time, so two payouts can't both take the same fee.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${p.hostId}, 0))`);
      const deducted = Math.min(p.amount, Math.max(0, await this.hostDebt(tx, p.hostId)));
      // Fees ate the whole payout: nothing to send.
      const settled = deducted === p.amount;
      await tx
        .update(payouts)
        .set({ status: settled ? 'paid' : 'released', releasedAt: now, paidAt: settled ? now : null, deducted, updatedAt: now })
        .where(eq(payouts.id, p.id));
      await tx.insert(hostLedgerEntries).values({ hostId: p.hostId, kind: 'stay_earning', amount: p.amount, bookingId: p.bookingId, payoutId: p.id });
      return true;
    });
  }

  /** Safety net for missed delayed jobs. Runs every 5 minutes in the worker. */
  async sweep(now = new Date()): Promise<number> {
    const due = await this.db
      .select({ id: payouts.id })
      .from(payouts)
      .where(and(eq(payouts.status, 'scheduled'), lte(payouts.releaseAt, now)))
      .limit(SWEEP_BATCH);
    let released = 0;
    for (const { id } of due) {
      try {
        if (await this.release(id, now)) released++;
      } catch (err) {
        this.logger.error({ err, payoutId: id }, 'Payout release failed');
      }
    }
    if (released) this.logger.log({ released }, 'Payout sweep');
    return released;
  }

  /** Fees the host still owes: released-but-unsent payouts minus the ledger balance (never below 0 in use). */
  async hostDebt(db: DbOrTx, hostId: string): Promise<Satang> {
    const { rows } = await db.execute<{ debt: number }>(sql`
      SELECT (
        (SELECT COALESCE(SUM(${payouts.amount} - ${payouts.deducted}), 0) FROM ${payouts}
          WHERE ${payouts.hostId} = ${hostId} AND ${inArray(payouts.status, ['released', 'failed'])})
        - (SELECT COALESCE(SUM(${hostLedgerEntries.amount}), 0) FROM ${hostLedgerEntries} WHERE ${hostLedgerEntries.hostId} = ${hostId})
      )::int AS debt`);
    return Number(rows[0]?.debt ?? 0);
  }
}
