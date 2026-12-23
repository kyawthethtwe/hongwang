import {
  ERROR_CODES,
  rentEndsOn,
  rentNoticeOn,
  rentPayBy,
  type CheckoutPaymentMethod,
  type RentIntentDto,
  type RentPaymentDto,
  type RentScheduleDto,
} from '@hongwang/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type Stripe from 'stripe';
import { AbilityFactory, assertCan, sub } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { iso } from '../../common/mappers';
import { AppException, conflict, forbidden, notFound } from '../../common/errors';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database } from '../../database/database.module';
import { bookings, payments, payouts, rentPayments } from '../../database/schema';
import type { BookingRow } from '../bookings/booking-transitions';
import { paymentMethodTypes, SIMULATED_CARD } from '../payments/payments.service';
import { StripeCustomers } from '../payments/stripe-customers.service';
import { StripeService } from '../payments/stripe.service';
import type { PayoutRow } from '../payouts/payout-ledger.service';
import { RentPayments, type RentRow } from './rent-payments.service';

const notPayable = (message = 'This month can’t be paid now.') => conflict(message, ERROR_CODES.rentNotPayable);

/** The month the guest can pay now: the earliest due or late one of a confirmed stay. */
export function payableSeq(b: Pick<BookingRow, 'status'>, rows: Pick<RentRow, 'seq' | 'status'>[]): number | null {
  if (b.status !== 'confirmed') return null;
  const open = rows.filter((r) => r.status === 'due' || r.status === 'late').sort((a, z) => a.seq - z.seq)[0];
  return open && open.seq > 1 ? open.seq : null;
}

/** Owner: Bookings & Payments module. The rent routes (packages/shared/src/schemas/rent.ts). */
@Injectable()
export class RentService {
  constructor(
    @InjectDb() private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly abilities: AbilityFactory,
    private readonly stripe: StripeService,
    private readonly customers: StripeCustomers,
    private readonly rent: RentPayments,
  ) {}

  async schedule(user: AuthUser, bookingId: string): Promise<RentScheduleDto> {
    const b = await this.readable(user, bookingId);
    const rows = await this.months(b.id);
    const showPayouts = user.id !== b.guestId;
    const payoutRows = showPayouts ? await this.db.select().from(payouts).where(eq(payouts.bookingId, b.id)) : [];
    const byMonth = new Map<string, PayoutRow>();
    for (const p of payoutRows) if (!p.depositSettlementId) byMonth.set(p.rentPaymentId ?? 'stay', p);
    return {
      bookingId: b.id,
      months: rows.map((r) => toRentDto(r, r.seq === 1 ? byMonth.get('stay') : byMonth.get(r.id))),
      autopay: b.rentAutopay,
      card: b.rentCardPm && b.rentCardLast4 ? { brand: b.rentCardBrand ?? '', last4: b.rentCardLast4 } : null,
      payableSeq: payableSeq(b, rows),
      deposit: { held: b.deposit, used: rows.reduce((n, r) => n + r.depositUsed, 0) },
      terminatedOn: b.terminatedOn,
    };
  }

  async setAutopay(user: AuthUser, bookingId: string, autopay: boolean): Promise<RentScheduleDto> {
    const b = await this.guestBooking(user, bookingId);
    await this.db.update(bookings).set({ rentAutopay: autopay, updatedAt: new Date() }).where(eq(bookings.id, b.id));
    return this.schedule(user, bookingId);
  }

  /** A PaymentIntent for the month the guest pays now. A card paid here is saved for autopay. */
  async createIntent(user: AuthUser, bookingId: string, seq: number, method: CheckoutPaymentMethod): Promise<RentIntentDto> {
    const { b, r } = await this.payableMonth(user, bookingId, seq);
    const base = { seq, amount: r.amount, currency: 'THB' as const };
    const stripe = this.stripe.client;
    if (!stripe) {
      await this.upsertSimulated(r, method);
      return { mode: 'simulated', clientSecret: null, publishableKey: null, ...base };
    }

    const types = paymentMethodTypes(method);
    const saveCard = method === 'card';
    const customer = await this.customers.forUser(b.guestId);
    const pi =
      (await this.reusableIntent(stripe, r, types, saveCard)) ??
      (await stripe.paymentIntents.create(
        {
          amount: r.amount,
          currency: 'thb',
          payment_method_types: types,
          description: `Hongwang rent ${b.ref}, month ${seq}`,
          metadata: { bookingId: b.id, ref: b.ref, rentPaymentId: r.id, seq: String(seq) },
          ...(customer ? { customer } : {}),
          ...(saveCard ? { setup_future_usage: 'off_session' as const } : {}),
        },
        { idempotencyKey: `rent-${r.id}-pi-${await this.intentCount(r.id)}-${types.join('+')}` },
      ));
    await this.db
      .insert(payments)
      .values({ bookingId: b.id, rentPaymentId: r.id, provider: 'stripe', stripePaymentIntentId: pi.id, method, status: 'pending', amount: r.amount, currency: 'THB' })
      .onConflictDoUpdate({ target: payments.stripePaymentIntentId, set: { method, updatedAt: new Date() }, setWhere: sql`${payments.status} in ('pending', 'failed')` });
    if (!pi.client_secret) throw new AppException(502, 'PAYMENTS_UNAVAILABLE', 'Stripe didn’t return a client secret');
    return { mode: 'stripe', clientSecret: pi.client_secret, publishableKey: this.stripe.publishableKey, ...base };
  }

  /** Dev only, like POST /payments/:id/simulate: pays through the webhook's code path. */
  async simulate(user: AuthUser, bookingId: string, seq: number): Promise<RentScheduleDto> {
    if (this.stripe.client || this.env.NODE_ENV === 'production') throw notFound('Route');
    const { r } = await this.payableMonth(user, bookingId, seq);
    const [pending] = await this.db
      .select({ method: payments.method })
      .from(payments)
      .where(and(eq(payments.rentPaymentId, r.id), eq(payments.provider, 'simulated'), eq(payments.status, 'pending')))
      .limit(1);
    const card = pending?.method !== 'promptpay';
    await this.rent.confirm(r.id, {
      provider: 'simulated',
      amount: r.amount,
      method: card ? 'card' : 'promptpay',
      last4: card ? SIMULATED_CARD.last4 : null,
      autopaid: false,
      card: card ? SIMULATED_CARD : null,
    });
    return this.schedule(user, bookingId);
  }

  // ---------------------------------------------------------------- helpers

  private months(bookingId: string) {
    return this.db.select().from(rentPayments).where(eq(rentPayments.bookingId, bookingId)).orderBy(asc(rentPayments.seq));
  }

  /** A monthly booking the caller can read (guest, host or admin). */
  private async readable(user: AuthUser, bookingId: string): Promise<BookingRow> {
    const [b] = await this.db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
    if (!b || b.stayType !== 'monthly' || !this.abilities.for(user).can('read', sub('Booking', b))) throw notFound('Booking');
    return b;
  }

  private async guestBooking(user: AuthUser, bookingId: string): Promise<BookingRow> {
    const b = await this.readable(user, bookingId);
    assertCan(this.abilities.for(user), 'pay', 'Booking', b);
    if (b.guestId !== user.id) throw forbidden('Only the guest pays the rent');
    return b;
  }

  private async payableMonth(user: AuthUser, bookingId: string, seq: number) {
    const b = await this.guestBooking(user, bookingId);
    const rows = await this.months(b.id);
    const r = rows.find((x) => x.seq === seq);
    if (!r) throw notFound('Month');
    if (r.status === 'paid') throw notPayable('This month is already paid.');
    if (payableSeq(b, rows) !== seq) throw notPayable(r.status === 'due' || r.status === 'late' ? 'Pay the earlier month first.' : undefined);
    return { b, r };
  }

  private async upsertSimulated(r: RentRow, method: CheckoutPaymentMethod) {
    const [pending] = await this.db
      .select({ id: payments.id })
      .from(payments)
      .where(and(eq(payments.rentPaymentId, r.id), eq(payments.provider, 'simulated'), eq(payments.status, 'pending')))
      .limit(1);
    if (pending) await this.db.update(payments).set({ method, updatedAt: new Date() }).where(eq(payments.id, pending.id));
    else await this.db.insert(payments).values({ bookingId: r.bookingId, rentPaymentId: r.id, provider: 'simulated', method, status: 'pending', amount: r.amount, currency: 'THB' });
  }

  /** The month's open link PaymentIntent (never the autopay one), switched to `types` if needed. */
  private async reusableIntent(stripe: Stripe, r: RentRow, types: string[], saveCard: boolean): Promise<Stripe.PaymentIntent | null> {
    const [row] = await this.db
      .select({ pi: payments.stripePaymentIntentId })
      .from(payments)
      .where(and(eq(payments.rentPaymentId, r.id), eq(payments.provider, 'stripe'), isNotNull(payments.stripePaymentIntentId), inArray(payments.status, ['pending', 'failed'])))
      .orderBy(desc(payments.createdAt))
      .limit(1);
    if (!row?.pi) return null;
    const pi = await stripe.paymentIntents.retrieve(row.pi);
    if (pi.status === 'processing' || pi.status === 'succeeded') {
      throw new AppException(409, 'PAYMENT_PROCESSING', 'Your payment is already being confirmed');
    }
    const open = pi.status === 'requires_payment_method' || pi.status === 'requires_confirmation' || pi.status === 'requires_action';
    if (!open || pi.metadata?.autopay === '1' || pi.amount !== r.amount) return null;
    const same = pi.payment_method_types.length === types.length && types.every((t) => pi.payment_method_types.includes(t));
    const saving = pi.setup_future_usage === 'off_session';
    if (same && saving === saveCard) return pi;
    return stripe.paymentIntents.update(pi.id, {
      payment_method_types: types,
      ...(saving !== saveCard ? { setup_future_usage: saveCard ? ('off_session' as const) : ('' as const) } : {}),
    });
  }

  private async intentCount(rentPaymentId: string) {
    const [row] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(payments)
      .where(and(eq(payments.rentPaymentId, rentPaymentId), eq(payments.provider, 'stripe')));
    return row?.n ?? 0;
  }
}

export function toRentDto(r: RentRow, payout?: PayoutRow): RentPaymentDto {
  return {
    seq: r.seq,
    start: r.periodStart,
    end: r.periodEnd,
    noticeOn: r.seq === 1 ? r.dueOn : rentNoticeOn(r.dueOn),
    dueOn: r.dueOn,
    payBy: rentPayBy(r.dueOn, r.periodEnd),
    endsOn: rentEndsOn(r.dueOn, r.periodEnd),
    amount: r.amount,
    status: r.status,
    paidAt: iso(r.paidAt),
    method: r.method,
    last4: r.last4,
    autopaid: r.autopaid,
    declined: !!r.declinedAt,
    termination:
      r.status === 'terminated'
        ? { daysStayed: r.daysStayed ?? 0, rentOwed: r.rentOwed ?? 0, fromDeposit: r.depositUsed, stillOwed: r.stillOwed ?? 0 }
        : null,
    payout: payout ? { amount: payout.amount, status: payout.status, releaseAt: payout.releaseAt.toISOString() } : null,
  };
}
