import type { MonthlyDepositMonths, NightPrice, RentPaymentStatus } from '@hongwang/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, date, index, integer, jsonb, pgTable, text, uniqueIndex, uuid, varchar, type AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  bookingActorEnum,
  bookingStatusEnum,
  cancellationPolicyEnum,
  paymentMethodEnum,
  paymentStatusEnum,
  stayTypeEnum,
} from './enums';
import { listings } from './listings';
import { createdAt, daterange, tstz, updatedAt } from './types';
import { users } from './users';

/**
 * Bookings. The no-double-booking guarantee is a Postgres constraint, not application code:
 *
 *   EXCLUDE USING gist (listing_id WITH =, stay WITH &&)
 *     WHERE (status IN ('payment_hold','confirmed','completed'))
 *
 * (see migrations/0002_booking_constraints.sql). `stay` is generated from check_in/check_out as
 * the half-open range [check_in, check_out). Prices are snapshotted at reservation time (satang).
 * host_id is denormalised from the listing so CASL can check ownership without a join.
 * Monthly stays lock their terms here; the price columns hold the first payment (rent + deposit).
 */
export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ref: varchar('ref', { length: 12 }).notNull().unique(),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'restrict' }),
    guestId: uuid('guest_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    hostId: uuid('host_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: bookingStatusEnum('status').notNull(),
    stayType: stayTypeEnum('stay_type').notNull().default('nightly'),
    checkIn: date('check_in', { mode: 'string' }).notNull(),
    checkOut: date('check_out', { mode: 'string' }).notNull(),
    stay: daterange('stay').generatedAlwaysAs(sql`daterange(check_in, check_out, '[)')`),
    guests: integer('guests').notNull(),
    nights: integer('nights').notNull(),
    // price snapshot (satang)
    nightlyPrices: jsonb('nightly_prices').$type<NightPrice[]>().notNull(),
    nightsSubtotal: integer('nights_subtotal').notNull(),
    weeklyDiscount: integer('weekly_discount').notNull().default(0),
    /** Taken off by an accepted special offer; nights_total is what's left. */
    offerDiscount: integer('offer_discount').notNull().default(0),
    nightsTotal: integer('nights_total').notNull(),
    cleaningFee: integer('cleaning_fee').notNull(),
    serviceFee: integer('service_fee').notNull(),
    total: integer('total').notNull(),
    hostFee: integer('host_fee').notNull(),
    hostPayout: integer('host_payout').notNull(),
    currency: varchar('currency', { length: 3 }).notNull().default('THB'),
    /** The host's latest special offer for all the nights. The price above changes when the guest accepts. */
    offerNightsTotal: integer('offer_nights_total'),
    offerSentAt: tstz('offer_sent_at'),
    // monthly stays: locked terms (null for nightly stays, deposit 0)
    months: integer('months'),
    monthlyRent: integer('monthly_rent'),
    deposit: integer('deposit').notNull().default(0),
    depositMonths: integer('deposit_months').$type<MonthlyDepositMonths>(),
    electricityRate: integer('electricity_rate'),
    waterRate: integer('water_rate'),
    // monthly rent: the guest's autopay setting and the card saved for it
    rentAutopay: boolean('rent_autopay').notNull().default(true),
    rentCardPm: text('rent_card_pm'),
    rentCardBrand: varchar('rent_card_brand', { length: 20 }),
    rentCardLast4: varchar('rent_card_last4', { length: 4 }),
    /** The day the guest gave notice to leave early; check_out moved to the day they picked. */
    noticeGivenOn: date('notice_given_on', { mode: 'string' }),
    /** Ended early for unpaid rent; check_out moved to this day. */
    terminatedOn: date('terminated_on', { mode: 'string' }),
    cancellationPolicy: cancellationPolicyEnum('cancellation_policy').notNull(),
    instant: boolean('instant').notNull(),
    message: text('message'),
    /** The guest's Idempotency-Key for POST /bookings; unique per guest (bookings_guest_idempotency_key_unique). */
    idempotencyKey: text('idempotency_key'),
    // lifecycle
    requestExpiresAt: tstz('request_expires_at'),
    holdExpiresAt: tstz('hold_expires_at'),
    approvedAt: tstz('approved_at'),
    confirmedAt: tstz('confirmed_at'),
    completedAt: tstz('completed_at'),
    rejectedAt: tstz('rejected_at'),
    rejectReason: text('reject_reason'),
    expiredAt: tstz('expired_at'),
    cancelledAt: tstz('cancelled_at'),
    cancelledBy: bookingActorEnum('cancelled_by'),
    cancelReason: text('cancel_reason'),
    refundAmount: integer('refund_amount'),
    hostPenalty: integer('host_penalty'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('bookings_guest_idx').on(t.guestId, t.checkIn),
    index('bookings_host_idx').on(t.hostId, t.status),
    index('bookings_listing_idx').on(t.listingId),
    // Inbox: a thread's booking and contact unlock.
    index('bookings_listing_guest_idx').on(t.listingId, t.guestId, t.createdAt),
    index('bookings_hold_expiry_idx').on(t.holdExpiresAt).where(sql`${t.status} = 'payment_hold'`),
    index('bookings_request_expiry_idx').on(t.requestExpiresAt).where(sql`${t.status} = 'requested'`),
    uniqueIndex('bookings_guest_idempotency_key_unique')
      .on(t.guestId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    check('bookings_not_own_listing', sql`${t.guestId} <> ${t.hostId}`),
    check('bookings_dates_valid', sql`${t.checkOut} > ${t.checkIn}`),
    check('bookings_guests_positive', sql`${t.guests} >= 1`),
    check(
      'bookings_monthly_terms',
      sql`${t.stayType} = 'nightly' or (${t.months} >= 1 and ${t.monthlyRent} > 0 and ${t.depositMonths} is not null
        and ${t.electricityRate} is not null and ${t.waterRate} is not null)`,
    ),
  ],
);

/** Append-only log of every status change. */
export const bookingEvents = pgTable(
  'booking_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    fromStatus: bookingStatusEnum('from_status'),
    toStatus: bookingStatusEnum('to_status').notNull(),
    actor: bookingActorEnum('actor').notNull(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [index('booking_events_booking_idx').on(t.bookingId, t.createdAt)],
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    provider: varchar('provider', { length: 20 }).notNull().default('stripe'),
    stripePaymentIntentId: text('stripe_payment_intent_id').unique(),
    method: paymentMethodEnum('method'),
    status: paymentStatusEnum('status').notNull().default('pending'),
    amount: integer('amount').notNull(),
    refundedAmount: integer('refunded_amount').notNull().default(0),
    /** The latest refund (null on refunds from before receipts existed). */
    refundedAt: tstz('refunded_at'),
    currency: varchar('currency', { length: 3 }).notNull().default('THB'),
    last4: varchar('last4', { length: 4 }),
    paidAt: tstz('paid_at'),
    /** A later month's rent; null for the checkout payment. */
    rentPaymentId: uuid('rent_payment_id').references((): AnyPgColumn => rentPayments.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('payments_booking_idx').on(t.bookingId), index('payments_rent_idx').on(t.rentPaymentId)],
);

/**
 * One row per month of a monthly stay (M5 batch 2). Month 1 is the checkout payment; later months
 * are charged on `due_on` (autopay) or paid from the link. The *_at columns make each step once-only.
 */
export const rentPayments = pgTable(
  'rent_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    seq: integer('seq').notNull(),
    periodStart: date('period_start', { mode: 'string' }).notNull(),
    periodEnd: date('period_end', { mode: 'string' }).notNull(),
    dueOn: date('due_on', { mode: 'string' }).notNull(),
    amount: integer('amount').notNull(),
    status: varchar('status', { length: 12 }).$type<RentPaymentStatus>().notNull().default('due'),
    noticeSentAt: tstz('notice_sent_at'),
    chargeTriedAt: tstz('charge_tried_at'),
    declinedAt: tstz('declined_at'),
    demandSentAt: tstz('demand_sent_at'),
    reminderSentAt: tstz('reminder_sent_at'),
    paidAt: tstz('paid_at'),
    method: paymentMethodEnum('method'),
    last4: varchar('last4', { length: 4 }),
    autopaid: boolean('autopaid').notNull().default(false),
    // ended for unpaid rent: the days stayed and what came off the deposit
    daysStayed: integer('days_stayed'),
    rentOwed: integer('rent_owed'),
    depositUsed: integer('deposit_used').notNull().default(0),
    stillOwed: integer('still_owed'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('rent_payments_booking_seq').on(t.bookingId, t.seq),
    index('rent_payments_open_idx').on(t.dueOn).where(sql`${t.status} in ('due', 'late')`),
    check('rent_payments_status', sql`${t.status} in ('due', 'paid', 'late', 'terminated', 'void')`),
    check('rent_payments_amounts', sql`${t.amount} > 0 AND ${t.depositUsed} >= 0 AND ${t.seq} >= 1`),
  ],
);

/** Stripe webhook idempotency: an event id is processed once. */
export const stripeEvents = pgTable('stripe_events', {
  id: text('id').primaryKey(),
  type: text('type').notNull(),
  receivedAt: createdAt(),
  processedAt: tstz('processed_at'),
});
