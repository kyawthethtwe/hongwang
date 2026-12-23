import {
  depositItemsTotal,
  depositRespondBy,
  depositSendBy,
  formatTHB,
  splitDeposit,
  todayInBangkok,
  type DepositAnswer,
  type Satang,
} from '@hongwang/shared';
import { Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNull, lt, lte, notExists, or, sql } from 'drizzle-orm';
import { badRequest, conflict } from '../../common/errors';
import { InjectDb, type Database, type DbOrTx } from '../../database/database.module';
import { bookings, depositSettlements, disputes, payments, rentPayments } from '../../database/schema';
import type { DepositItem } from '../../database/schema/move-out';
import type { BookingRow } from '../bookings/booking-transitions';
import { DisputeEmails } from '../disputes/dispute-emails.service';
import { RefundsService } from '../payments/refunds.service';
import { PayoutLedger, type PayoutRow } from '../payouts/payout-ledger.service';
import { MoveOutEmails } from './move-out-emails.service';

export type SettlementRow = typeof depositSettlements.$inferSelect;

export interface DepositSettled {
  settlementId: string;
  kept: Satang;
  refunded: Satang;
  payout: PayoutRow | null;
}

const SWEEP_BATCH = 200;

/** Owner: Bookings & Payments module. A monthly stay's deposit after move-out. Every step runs on the locked row, so overlaps are safe. */
@Injectable()
export class Deposits {
  private readonly logger = new Logger(Deposits.name);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly refunds: RefundsService,
    private readonly ledger: PayoutLedger,
    private readonly emails: MoveOutEmails,
    private readonly disputeEmails: DisputeEmails,
  ) {}

  /** What's left: never more than the checkout payment still holds, and nothing after a lost chargeback. */
  async balance(db: DbOrTx, b: BookingRow): Promise<{ usedForRent: Satang; left: Satang }> {
    const [used] = await db
      .select({ n: sql<number>`coalesce(sum(${rentPayments.depositUsed}), 0)::int` })
      .from(rentPayments)
      .where(eq(rentPayments.bookingId, b.id));
    const [pay] = await db
      .select({ amount: payments.amount, refunded: payments.refundedAmount })
      .from(payments)
      .where(and(eq(payments.bookingId, b.id), isNull(payments.rentPaymentId), inArray(payments.status, ['succeeded', 'partially_refunded', 'refunded'])))
      .orderBy(desc(payments.createdAt))
      .limit(1);
    const [lost] = await db
      .select({ id: disputes.id })
      .from(disputes)
      .where(and(eq(disputes.bookingId, b.id), eq(disputes.source, 'chargeback'), eq(disputes.decision, 'full')))
      .limit(1);
    const usedForRent = used?.n ?? 0;
    const inPayment = !pay || lost ? 0 : pay.amount - pay.refunded;
    return { usedForRent, left: Math.max(0, Math.min(b.deposit - usedForRent, inPayment)) };
  }

  // ---------------------------------------------------------------- the host, then the guest

  /** The host's damage items, sent once; the photos were checked by the caller. */
  async sendItems(b: BookingRow, items: DepositItem[], now: Date): Promise<void> {
    const today = todayInBangkok(now);
    const id = await this.db.transaction(async (tx) => {
      const s = await this.lock(tx, b.id);
      if (!s) throw conflict('You can send items from the move-out day.');
      if (s.status !== 'open') throw conflict('You already sent the items for this stay.');
      if (today > s.sendBy) throw conflict('The 3 days to send items are over, so the whole deposit goes back.');
      const { left } = await this.balance(tx, b);
      if (depositItemsTotal(items) > left) throw badRequest(`The items can’t add up to more than the deposit, ${formatTHB(left)}.`);
      await tx
        .update(depositSettlements)
        .set({ status: 'proposed', items, sentAt: now, respondBy: depositRespondBy(today), updatedAt: now })
        .where(eq(depositSettlements.id, s.id));
      return s.id;
    });
    await this.emails.itemsSent(id);
  }

  async agree(b: BookingRow, now: Date): Promise<void> {
    const done = await this.db.transaction(async (tx) => {
      const s = await this.proposed(tx, b.id);
      return this.settle(tx, s, b, depositItemsTotal(s.items), 'agreed', now);
    });
    await this.afterSettled(done);
  }

  /** The guest doesn't agree: a deposit dispute, decided by an admin. */
  async dispute(b: BookingRow, message: string, now: Date): Promise<void> {
    const id = await this.db.transaction(async (tx) => {
      const s = await this.proposed(tx, b.id);
      if (s.respondBy && todayInBangkok(now) > s.respondBy) throw conflict('The 3 days to answer are over.');
      const [row] = await tx
        .insert(disputes)
        .values({ bookingId: b.id, source: 'deposit', openedById: b.guestId, description: message, disputedAmount: depositItemsTotal(s.items), createdAt: now })
        .returning({ id: disputes.id });
      await tx
        .update(depositSettlements)
        .set({ status: 'disputed', answer: 'disputed', answeredAt: now, updatedAt: now })
        .where(eq(depositSettlements.id, s.id));
      return row!.id;
    });
    await this.disputeEmails.opened(id);
  }

  // ---------------------------------------------------------------- settling

  /** Pays the host `keep` (no fee) and refunds the rest. If Stripe refuses the refund, the transaction rolls back. */
  async settle(tx: DbOrTx, s: SettlementRow, b: BookingRow, keep: Satang, answer: DepositAnswer | null, now: Date): Promise<DepositSettled> {
    if (s.status === 'settled') throw conflict('This deposit is already settled.');
    if (await this.chargebackOpen(tx, b.id)) throw conflict('The guest’s bank is looking into this payment. The deposit can be settled after that.');
    const { left } = await this.balance(tx, b);
    const { kept, refund } = splitDeposit(left, keep);
    const refunded = await this.refunds.refund(tx, b.id, refund, 'deposit');
    const payout = await this.ledger.scheduleDeposit(tx, { settlementId: s.id, bookingId: b.id, hostId: b.hostId, amount: kept, releaseAt: now });
    await tx
      .update(depositSettlements)
      .set({ status: 'settled', kept, refunded, settledAt: now, answer, answeredAt: s.answeredAt ?? (answer ? now : null), updatedAt: now })
      .where(eq(depositSettlements.id, s.id));
    return { settlementId: s.id, kept, refunded, payout };
  }

  /** After the commit. */
  async afterSettled(d: DepositSettled): Promise<void> {
    if (d.payout) await this.ledger.enqueueRelease(d.payout);
    await this.emails.settled(d.settlementId);
  }

  async lock(tx: DbOrTx, bookingId: string): Promise<SettlementRow | null> {
    const [s] = await tx.select().from(depositSettlements).where(eq(depositSettlements.bookingId, bookingId)).for('update').limit(1);
    return s ?? null;
  }

  private async proposed(tx: DbOrTx, bookingId: string): Promise<SettlementRow> {
    const s = await this.lock(tx, bookingId);
    if (s?.status !== 'proposed') throw conflict('There’s nothing to answer for this deposit now.');
    return s;
  }

  private async chargebackOpen(db: DbOrTx, bookingId: string): Promise<boolean> {
    const rows = await db
      .select({ id: disputes.id })
      .from(disputes)
      .where(and(eq(disputes.bookingId, bookingId), eq(disputes.source, 'chargeback'), eq(disputes.status, 'open')))
      .limit(1);
    return rows.length > 0;
  }

  // ---------------------------------------------------------------- sweep

  /** Opens settlements on move-out day, then settles the ones whose deadline passed. */
  async sweep(now: Date): Promise<{ opened: number; settled: number }> {
    const today = todayInBangkok(now);
    let opened = 0;
    let settled = 0;
    const ended = await this.db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.stayType, 'monthly'),
          inArray(bookings.status, ['confirmed', 'completed']),
          gt(bookings.deposit, 0),
          lte(bookings.checkOut, today),
          notExists(this.db.select({ one: sql`1` }).from(depositSettlements).where(eq(depositSettlements.bookingId, bookings.id))),
          // A last month still being collected can come off the deposit first.
          notExists(
            this.db
              .select({ one: sql`1` })
              .from(rentPayments)
              .where(and(eq(rentPayments.bookingId, bookings.id), inArray(rentPayments.status, ['due', 'late']))),
          ),
        ),
      )
      .limit(SWEEP_BATCH);
    for (const b of ended) if (await this.safely(b.id, () => this.open(b, now))) opened++;

    const due = await this.db
      .select({ s: depositSettlements, b: bookings })
      .from(depositSettlements)
      .innerJoin(bookings, eq(bookings.id, depositSettlements.bookingId))
      .where(
        and(
          or(
            and(eq(depositSettlements.status, 'open'), lt(depositSettlements.sendBy, today)),
            and(eq(depositSettlements.status, 'proposed'), lt(depositSettlements.respondBy, today)),
          ),
          // Stripe can't refund a payment with an open chargeback: wait for the bank.
          notExists(
            this.db
              .select({ one: sql`1` })
              .from(disputes)
              .where(and(eq(disputes.bookingId, bookings.id), eq(disputes.source, 'chargeback'), eq(disputes.status, 'open'))),
          ),
        ),
      )
      .limit(SWEEP_BATCH);
    for (const { s, b } of due) if (await this.safely(b.id, () => this.expire(s, b, now))) settled++;
    if (opened || settled) this.logger.log({ opened, settled }, 'Deposit sweep');
    return { opened, settled };
  }

  /** The host's 3 days start. Nothing left of the deposit: settled at once, without emails. */
  private async open(b: BookingRow, now: Date): Promise<boolean> {
    const { left } = await this.balance(this.db, b);
    const nothing = left === 0 ? { status: 'settled' as const, kept: 0, refunded: 0, settledAt: now } : {};
    const [row] = await this.db
      .insert(depositSettlements)
      .values({ bookingId: b.id, sendBy: depositSendBy(todayInBangkok(now)), createdAt: now, ...nothing })
      .onConflictDoNothing()
      .returning({ id: depositSettlements.id });
    if (row && left > 0) await this.emails.depositOpen(row.id, left);
    return !!row;
  }

  /** No items in 3 days: everything goes back. No answer to them in 3 days: the guest agreed. */
  private async expire(found: SettlementRow, b: BookingRow, now: Date): Promise<boolean> {
    const done = await this.db.transaction(async (tx) => {
      const s = await this.lock(tx, b.id);
      if (!s || s.status !== found.status) return null;
      return s.status === 'open' ? this.settle(tx, s, b, 0, null, now) : this.settle(tx, s, b, depositItemsTotal(s.items), 'no_answer', now);
    });
    if (done) await this.afterSettled(done);
    return !!done;
  }

  private async safely(bookingId: string, fn: () => Promise<boolean>) {
    try {
      return await fn();
    } catch (err) {
      this.logger.error({ err, bookingId }, 'Deposit step failed; the next sweep tries again');
      return false;
    }
  }
}
