import {
  addDays,
  daysBetween,
  formatTHB,
  lastMonthRent,
  monthlyPeriods,
  nextRentStep,
  RENT_NOTICE_DAYS,
  rentEndsOn,
  rentHostPayout,
  rentPayoutReleaseAt,
  rentTermination,
  todayInBangkok,
  type IsoDate,
  type PaymentMethod,
  type RentMonthState,
  type RentStep,
  type Satang,
} from '@hongwang/shared';
import { Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNull, lte, notExists, sql } from 'drizzle-orm';
import { InjectDb, type Database, type DbOrTx } from '../../database/database.module';
import { bookingEvents, bookings, payments, rentPayments, stayExtensions } from '../../database/schema';
import { BookingTimeouts } from '../bookings/booking-timeouts.service';
import type { BookingRow } from '../bookings/booking-transitions';
import { RefundsService } from '../payments/refunds.service';
import { StripeCustomers } from '../payments/stripe-customers.service';
import { StripeService } from '../payments/stripe.service';
import { PayoutLedger } from '../payouts/payout-ledger.service';
import { Receipts } from '../receipts/receipts.service';
import { RentEmails } from './rent-emails.service';

export type RentRow = typeof rentPayments.$inferSelect;

/** A card saved for autopay: Stripe's PaymentMethod id and what the guest sees. */
export interface SavedCard {
  pm: string;
  brand: string;
  last4: string;
}

/** What a successful rent payment tells us (webhook, the autopay response or the dev simulator). */
export interface RentPaid {
  provider: 'stripe' | 'simulated';
  paymentIntentId?: string | null;
  amount: Satang;
  method: PaymentMethod | null;
  last4: string | null;
  autopaid: boolean;
  /** Set when the card was saved for the next months. */
  card?: SavedCard | null;
  paidAt?: Date;
}

export type RentConfirmOutcome = 'paid' | 'already_paid' | 'refunded' | 'missing';

const SWEEP_BATCH = 500;
/** A month can take a few steps in one sweep (charge, then the demand when declined). */
const MAX_STEPS = 4;

const stateOf = (r: RentRow, autopay: boolean): RentMonthState => ({
  seq: r.seq,
  dueOn: r.dueOn,
  periodEnd: r.periodEnd,
  status: r.status,
  noticeSent: !!r.noticeSentAt,
  autopay,
  chargeTried: !!r.chargeTriedAt,
  chargeFailed: !!r.declinedAt,
  reminderSent: !!r.reminderSentAt,
});

/**
 * Owner: Bookings & Payments module. Monthly rent (M5 batch 2): each month's row, autopay, the
 * notices and demands, and ending a stay whose rent isn't paid. The sweep (every 5 minutes in the
 * worker) runs each month's next step; every step is claimed with a conditional update, so overlaps are safe.
 */
@Injectable()
export class RentPayments {
  private readonly logger = new Logger(RentPayments.name);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly stripe: StripeService,
    private readonly customers: StripeCustomers,
    private readonly refunds: RefundsService,
    private readonly ledger: PayoutLedger,
    private readonly timeouts: BookingTimeouts,
    private readonly emails: RentEmails,
    private readonly receipts: Receipts,
  ) {}

  // ---------------------------------------------------------------- schedule

  /** In the transaction that confirms a monthly booking: its months (month 1 paid at checkout) and the saved card. */
  async createSchedule(
    tx: DbOrTx,
    b: BookingRow,
    paid: { at: Date; method: PaymentMethod | null; last4: string | null; card?: SavedCard | null },
  ): Promise<void> {
    if (b.stayType !== 'monthly' || !b.months || !b.monthlyRent) return;
    const rent = b.monthlyRent;
    await tx
      .insert(rentPayments)
      .values(
        monthlyPeriods(b.checkIn, b.months).map((p) => ({
          bookingId: b.id,
          seq: p.seq,
          periodStart: p.start,
          periodEnd: p.end,
          dueOn: p.dueOn,
          amount: rent,
          ...(p.seq === 1 ? { status: 'paid' as const, paidAt: paid.at, method: paid.method, last4: paid.last4 } : {}),
        })),
      )
      .onConflictDoNothing();
    if (paid.card) await this.saveCard(tx, b.id, paid.card);
  }

  /** Staying longer: the added months, after the current ones. In the transaction that moves check-out. */
  async addMonths(tx: DbOrTx, b: BookingRow, months: number): Promise<void> {
    const from = b.months ?? 0;
    await tx.insert(rentPayments).values(
      monthlyPeriods(b.checkIn, from + months)
        .slice(from)
        .map((p) => ({ bookingId: b.id, seq: p.seq, periodStart: p.start, periodEnd: p.end, dueOn: p.dueOn, amount: b.monthlyRent! })),
    );
  }

  /** The stay's months, locked so none is paid while the end date changes. Lock the booking first. */
  lockMonths(tx: DbOrTx, bookingId: string): Promise<RentRow[]> {
    return tx.select().from(rentPayments).where(eq(rentPayments.bookingId, bookingId)).orderBy(asc(rentPayments.seq)).for('update');
  }

  /** Leaving early: charges the last month for the days stayed and voids later ones. `changed`: months whose open payments to cancel. */
  async cutMonths(tx: DbOrTx, rows: RentRow[], moveOut: IsoDate, now: Date): Promise<{ last: RentRow; days: number; changed: string[] }> {
    const month = rows.find((r) => r.periodStart < moveOut && moveOut <= r.periodEnd)!;
    const { days, amount } = lastMonthRent({ start: month.periodStart, end: month.periodEnd, amount: month.amount }, moveOut);
    const cut = moveOut < month.periodEnd;
    if (cut) await tx.update(rentPayments).set({ periodEnd: moveOut, amount, updatedAt: now }).where(eq(rentPayments.id, month.id));
    const later = rows.filter((r) => r.seq > month.seq && (r.status === 'due' || r.status === 'late')).map((r) => r.id);
    if (later.length) await tx.update(rentPayments).set({ status: 'void', updatedAt: now }).where(inArray(rentPayments.id, later));
    return { last: { ...month, periodEnd: moveOut, amount }, days, changed: cut ? [month.id, ...later] : later };
  }

  private saveCard(tx: DbOrTx, bookingId: string, card: SavedCard) {
    return tx
      .update(bookings)
      .set({ rentCardPm: card.pm, rentCardBrand: card.brand, rentCardLast4: card.last4, updatedAt: new Date() })
      .where(eq(bookings.id, bookingId));
  }

  /** Confirmed monthly stays from before rent rows existed get their schedule. */
  private async backfill(): Promise<void> {
    const missing = await this.db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.stayType, 'monthly'),
          eq(bookings.status, 'confirmed'),
          notExists(this.db.select({ one: sql`1` }).from(rentPayments).where(eq(rentPayments.bookingId, bookings.id))),
        ),
      )
      .limit(100);
    for (const b of missing) {
      await this.db.transaction(async (tx) => {
        const [pay] = await tx
          .select()
          .from(payments)
          .where(and(eq(payments.bookingId, b.id), isNull(payments.rentPaymentId), eq(payments.status, 'succeeded')))
          .limit(1);
        await this.createSchedule(tx, b, { at: b.confirmedAt ?? new Date(), method: pay?.method ?? null, last4: pay?.last4 ?? null });
      });
    }
  }

  // ---------------------------------------------------------------- paying

  /**
   * A later month was paid (webhook, autopay or simulate): mark it paid, schedule the host's payout
   * (rent less 5%) and save the card. Idempotent per PaymentIntent. Money for a month that is already
   * paid or ended goes back in full.
   */
  async confirm(rentPaymentId: string, info: RentPaid): Promise<RentConfirmOutcome> {
    const paidAt = info.paidAt ?? new Date();
    const result = await this.db.transaction(async (tx) => {
      const [r] = await tx.select().from(rentPayments).where(eq(rentPayments.id, rentPaymentId)).for('update').limit(1);
      if (!r) return { outcome: 'missing' as const };
      const [b] = await tx.select().from(bookings).where(eq(bookings.id, r.bookingId)).limit(1);
      const payment = await this.recordSucceeded(tx, r, info, paidAt);
      if (!payment) return { outcome: 'already_paid' as const };
      await this.receipts.record(tx, payment.id);
      if (b?.status === 'confirmed' && (r.status === 'due' || r.status === 'late')) {
        await tx
          .update(rentPayments)
          .set({ status: 'paid', paidAt, method: info.method, last4: info.last4, autopaid: info.autopaid, updatedAt: new Date() })
          .where(eq(rentPayments.id, r.id));
        if (info.card) await this.saveCard(tx, b.id, info.card);
        // The guest gave notice while this payment was open: the month got cheaper.
        if (info.amount > r.amount) await this.refunds.refundPayment(tx, payment.id, info.amount - r.amount, 'rent-overpaid');
        const payout = await this.ledger.scheduleRent(tx, {
          id: r.id,
          bookingId: b.id,
          hostId: b.hostId,
          amount: rentHostPayout(r.amount),
          releaseAt: rentPayoutReleaseAt(r.dueOn, paidAt),
        });
        return { outcome: 'paid' as const, payout };
      }
      const refunded = await this.refunds.refundPayment(tx, payment.id, info.amount, r.status === 'paid' ? 'rent-duplicate' : 'rent-late');
      this.logger.warn({ rentPaymentId, status: r.status, refunded }, 'Rent paid for a month that was already settled; refunded');
      return { outcome: 'refunded' as const };
    });
    if (result.outcome === 'paid') {
      if (result.payout) await this.ledger.enqueueRelease(result.payout);
      await this.emails.paid(rentPaymentId);
    }
    return result.outcome;
  }

  /** The payments row for this money, now succeeded; null if this PaymentIntent was already recorded. */
  private async recordSucceeded(tx: DbOrTx, r: RentRow, info: RentPaid, paidAt: Date): Promise<{ id: string } | null> {
    const values = { status: 'succeeded' as const, method: info.method, last4: info.last4, paidAt, amount: info.amount, updatedAt: new Date() };
    if (info.provider === 'stripe' && info.paymentIntentId) {
      const [row] = await tx
        .insert(payments)
        .values({ bookingId: r.bookingId, rentPaymentId: r.id, provider: 'stripe', stripePaymentIntentId: info.paymentIntentId, currency: 'THB', ...values })
        .onConflictDoUpdate({
          target: payments.stripePaymentIntentId,
          set: values,
          setWhere: sql`${payments.status} in ('pending', 'failed', 'cancelled')`,
        })
        .returning({ id: payments.id });
      return row ?? null;
    }
    const [pending] = await tx
      .select({ id: payments.id })
      .from(payments)
      .where(and(eq(payments.rentPaymentId, r.id), eq(payments.provider, 'simulated'), eq(payments.status, 'pending')))
      .limit(1);
    if (pending) {
      await tx.update(payments).set(values).where(eq(payments.id, pending.id));
      return pending;
    }
    const [row] = await tx
      .insert(payments)
      .values({ bookingId: r.bookingId, rentPaymentId: r.id, provider: 'simulated', currency: 'THB', ...values })
      .returning({ id: payments.id });
    return row ?? null;
  }

  /** Autopay on the due day: the saved card, off-session. A decline isn't retried; the demand follows. */
  async charge(rentPaymentId: string, now = new Date()): Promise<void> {
    const [r] = await this.db
      .update(rentPayments)
      .set({ chargeTriedAt: now, updatedAt: now })
      .where(and(eq(rentPayments.id, rentPaymentId), eq(rentPayments.status, 'due'), isNull(rentPayments.chargeTriedAt)))
      .returning();
    if (!r) return;
    const [b] = await this.db.select().from(bookings).where(eq(bookings.id, r.bookingId)).limit(1);
    if (!b?.rentCardPm) return this.declined(r.id, now);

    const stripe = this.stripe.client;
    if (!stripe) {
      await this.confirm(r.id, { provider: 'simulated', amount: r.amount, method: 'card', last4: b.rentCardLast4, autopaid: true, paidAt: now });
      return;
    }
    try {
      const customer = await this.customers.forUser(b.guestId);
      const pi = await stripe.paymentIntents.create(
        {
          amount: r.amount,
          currency: 'thb',
          customer: customer ?? undefined,
          payment_method: b.rentCardPm,
          payment_method_types: ['card'],
          off_session: true,
          confirm: true,
          description: `Hongwang rent ${b.ref}, month ${r.seq}`,
          metadata: { bookingId: b.id, ref: b.ref, rentPaymentId: r.id, seq: String(r.seq), autopay: '1' },
        },
        { idempotencyKey: `rent-${r.id}-autopay` },
      );
      if (pi.status === 'succeeded') {
        await this.confirm(r.id, {
          provider: 'stripe',
          paymentIntentId: pi.id,
          amount: pi.amount_received || pi.amount,
          method: 'card',
          last4: b.rentCardLast4,
          autopaid: true,
        });
        return;
      }
      await this.recordIntent(r, pi.id, pi.status === 'processing' ? 'pending' : 'failed');
      // e.g. requires_action: the bank wants the guest there, so they pay from the link.
      if (pi.status !== 'processing') await this.declined(r.id, now);
    } catch (err) {
      const piId = (err as { raw?: { payment_intent?: { id?: string } } }).raw?.payment_intent?.id;
      if (piId) await this.recordIntent(r, piId, 'failed');
      this.logger.warn({ err, rentPaymentId }, 'Autopay charge failed');
      await this.declined(r.id, now);
    }
  }

  private async recordIntent(r: RentRow, paymentIntentId: string, status: 'pending' | 'failed') {
    await this.db
      .insert(payments)
      .values({ bookingId: r.bookingId, rentPaymentId: r.id, provider: 'stripe', stripePaymentIntentId: paymentIntentId, method: 'card', status, amount: r.amount, currency: 'THB' })
      .onConflictDoNothing({ target: payments.stripePaymentIntentId });
  }

  /** The autopay charge was declined (also from the payment_failed webhook). Once only. */
  async declined(rentPaymentId: string, now = new Date()): Promise<void> {
    await this.db
      .update(rentPayments)
      .set({ declinedAt: now, updatedAt: now })
      .where(and(eq(rentPayments.id, rentPaymentId), isNull(rentPayments.declinedAt)));
  }

  // ---------------------------------------------------------------- sweep

  async sweep(now = new Date()): Promise<number> {
    const today = todayInBangkok(now);
    await this.backfill();
    await this.voidEnded(now);
    const open = await this.db
      .select({ id: rentPayments.id })
      .from(rentPayments)
      .innerJoin(bookings, eq(bookings.id, rentPayments.bookingId))
      .where(
        and(
          eq(bookings.status, 'confirmed'),
          inArray(rentPayments.status, ['due', 'late']),
          gt(rentPayments.seq, 1),
          lte(rentPayments.dueOn, addDays(today, RENT_NOTICE_DAYS)),
        ),
      )
      .orderBy(asc(rentPayments.dueOn))
      .limit(SWEEP_BATCH);
    let steps = 0;
    for (const { id } of open) {
      try {
        steps += await this.advance(id, now, today);
      } catch (err) {
        this.logger.error({ err, rentPaymentId: id }, 'Rent step failed');
      }
    }
    if (steps) this.logger.log({ steps }, 'Rent sweep');
    return steps;
  }

  /** Runs one month's steps that are due on `today` (rent.ts nextRentStep). Returns how many ran. */
  async advance(rentPaymentId: string, now = new Date(), today = todayInBangkok(now)): Promise<number> {
    let ran = 0;
    for (let i = 0; i < MAX_STEPS; i++) {
      const [row] = await this.db
        .select({ r: rentPayments, autopay: bookings.rentAutopay, card: bookings.rentCardPm, status: bookings.status })
        .from(rentPayments)
        .innerJoin(bookings, eq(bookings.id, rentPayments.bookingId))
        .where(eq(rentPayments.id, rentPaymentId))
        .limit(1);
      if (!row || row.status !== 'confirmed') break;
      const step = nextRentStep(stateOf(row.r, row.autopay && !!row.card), today);
      if (!step) break;
      await this.run(step, row.r.id, now);
      ran++;
    }
    return ran;
  }

  private async run(step: RentStep, id: string, now: Date): Promise<void> {
    switch (step) {
      case 'notice':
        if (await this.claim(id, now, { noticeSentAt: now }, 'due', 'noticeSentAt')) await this.emails.notice(id);
        return;
      case 'charge':
        return this.charge(id, now);
      case 'demand':
        if (await this.claim(id, now, { status: 'late', demandSentAt: now }, 'due', 'demandSentAt')) await this.emails.demand(id);
        return;
      case 'reminder':
        if (await this.claim(id, now, { reminderSentAt: now }, 'late', 'reminderSentAt')) await this.emails.reminder(id);
        return;
      case 'terminate':
        await this.terminate(id, now);
        return;
    }
  }

  /** Sets `set` if the month is still `status` and `once` is unset. True when this call did it. */
  private async claim(
    id: string,
    now: Date,
    set: Partial<RentRow>,
    status: RentRow['status'],
    once: 'noticeSentAt' | 'demandSentAt' | 'reminderSentAt',
  ): Promise<boolean> {
    const [row] = await this.db
      .update(rentPayments)
      .set({ ...set, updatedAt: now })
      .where(and(eq(rentPayments.id, id), eq(rentPayments.status, status), isNull(rentPayments[once])))
      .returning({ id: rentPayments.id });
    return !!row;
  }

  /** Months still open on a stay that was cancelled or is over: nothing more is due. */
  private async voidEnded(now: Date) {
    await this.db
      .update(rentPayments)
      .set({ status: 'void', updatedAt: now })
      .where(
        and(
          inArray(rentPayments.status, ['due', 'late']),
          inArray(rentPayments.bookingId, this.db.select({ id: bookings.id }).from(bookings).where(inArray(bookings.status, ['cancelled', 'completed']))),
        ),
      );
  }

  // ---------------------------------------------------------------- ending the stay

  /**
   * Still unpaid on day 7: the stay ends that day. The days stayed come off the deposit and the host
   * gets them less 5%; later months are void and the check-out moves, so the dates open up.
   */
  async terminate(rentPaymentId: string, now = new Date()): Promise<boolean> {
    const today = todayInBangkok(now);
    const done = await this.db.transaction(async (tx) => {
      const [first] = await tx.select({ bookingId: rentPayments.bookingId }).from(rentPayments).where(eq(rentPayments.id, rentPaymentId)).limit(1);
      if (!first) return null;
      // Lock the booking, then the month (paying locks only the month, so they can't deadlock).
      const [b] = await tx.select().from(bookings).where(eq(bookings.id, first.bookingId)).for('update').limit(1);
      const [r] = await tx.select().from(rentPayments).where(eq(rentPayments.id, rentPaymentId)).for('update').limit(1);
      if (!b || !r) return null;
      if (b.status !== 'confirmed' || nextRentStep(stateOf(r, b.rentAutopay && !!b.rentCardPm), today) !== 'terminate') return null;
      const endsOn = rentEndsOn(r.dueOn, r.periodEnd);

      const [used] = await tx
        .select({ n: sql<number>`coalesce(sum(${rentPayments.depositUsed}), 0)::int` })
        .from(rentPayments)
        .where(eq(rentPayments.bookingId, b.id));
      const t = rentTermination({ start: r.periodStart, end: r.periodEnd, amount: r.amount }, endsOn, b.deposit - (used?.n ?? 0));
      await tx
        .update(rentPayments)
        .set({ status: 'terminated', daysStayed: t.daysStayed, rentOwed: t.rentOwed, depositUsed: t.fromDeposit, stillOwed: t.stillOwed, updatedAt: now })
        .where(eq(rentPayments.id, r.id));
      await tx
        .update(rentPayments)
        .set({ status: 'void', updatedAt: now })
        .where(and(eq(rentPayments.bookingId, b.id), gt(rentPayments.seq, r.seq), inArray(rentPayments.status, ['due', 'late'])));
      await tx
        .update(bookings)
        .set({ checkOut: endsOn, nights: daysBetween(b.checkIn, endsOn), terminatedOn: endsOn, updatedAt: now })
        .where(eq(bookings.id, b.id));
      await tx
        .update(stayExtensions)
        .set({ status: 'withdrawn', answeredAt: now, updatedAt: now })
        .where(and(eq(stayExtensions.bookingId, b.id), eq(stayExtensions.status, 'pending')));
      await tx.insert(bookingEvents).values({
        bookingId: b.id,
        fromStatus: 'confirmed',
        toStatus: 'confirmed',
        actor: 'system',
        note: `Stay ended ${endsOn} for unpaid rent (${r.periodStart} – ${r.periodEnd}); ${formatTHB(t.fromDeposit)} taken from the deposit`,
      });
      const payout = await this.ledger.scheduleRent(tx, { id: r.id, bookingId: b.id, hostId: b.hostId, amount: t.hostPayout, releaseAt: now });
      return { bookingId: b.id, endsOn, payout };
    });
    if (!done) return false;
    await this.refunds.cancelPending(done.bookingId, rentPaymentId);
    await this.timeouts.completeAfter(done.bookingId, done.endsOn);
    if (done.payout) await this.ledger.enqueueRelease(done.payout);
    await this.emails.ended(rentPaymentId);
    return true;
  }
}
