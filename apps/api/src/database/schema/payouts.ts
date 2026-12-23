import type { LedgerEntryKind, PayoutAccountStatus, PayoutStatus, ThaiBankId } from '@hongwang/shared';
import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { bookings, rentPayments } from './bookings';
import { depositSettlements } from './move-out';
import { createdAt, tstz, updatedAt } from './types';
import { users } from './users';

/** A host's bank account for payouts (M4), one per host. The number is stored encrypted. */
export const hostPayoutAccounts = pgTable(
  'host_payout_accounts',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    bank: varchar('bank', { length: 10 }).$type<ThaiBankId>().notNull(),
    accountName: varchar('account_name', { length: 120 }).notNull(),
    /** AES-256-GCM with PAYOUT_ENCRYPTION_KEY (common/crypto.ts). */
    accountNumberEnc: text('account_number_enc').notNull(),
    accountLast4: varchar('account_last4', { length: 4 }).notNull(),
    status: varchar('status', { length: 10 }).$type<PayoutAccountStatus>().notNull().default('pending'),
    rejectReason: text('reject_reason'),
    verifiedById: uuid('verified_by_id').references(() => users.id, { onDelete: 'set null' }),
    verifiedAt: tstz('verified_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('host_payout_accounts_status', sql`${t.status} in ('pending', 'verified', 'rejected')`),
    index('host_payout_accounts_status_idx').on(t.status, t.updatedAt),
  ],
);

/** One per paid booking, plus a monthly stay's later months (`rent_payment_id`) and its deposit (`deposit_settlement_id`). */
export const payouts = pgTable(
  'payouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    rentPaymentId: uuid('rent_payment_id')
      .unique()
      .references(() => rentPayments.id, { onDelete: 'restrict' }),
    depositSettlementId: uuid('deposit_settlement_id')
      .unique()
      .references(() => depositSettlements.id, { onDelete: 'restrict' }),
    hostId: uuid('host_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    status: varchar('status', { length: 10 }).$type<PayoutStatus>().notNull().default('scheduled'),
    /** The stay's earnings (satang), lowered by a partial refund. */
    amount: integer('amount').notNull(),
    /** Fees the host owed, taken off at release. Sent: amount - deducted. */
    deducted: integer('deducted').notNull().default(0),
    releaseAt: tstz('release_at').notNull(),
    releasedAt: tstz('released_at'),
    paidAt: tstz('paid_at'),
    paidById: uuid('paid_by_id').references(() => users.id, { onDelete: 'set null' }),
    reference: varchar('reference', { length: 60 }),
    failureReason: text('failure_reason'),
    cancelledAt: tstz('cancelled_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('payouts_status', sql`${t.status} in ('scheduled', 'on_hold', 'released', 'paid', 'failed', 'cancelled')`),
    check('payouts_amounts', sql`${t.amount} >= 0 AND ${t.deducted} >= 0 AND ${t.deducted} <= ${t.amount}`),
    uniqueIndex('payouts_one_per_booking').on(t.bookingId).where(sql`${t.rentPaymentId} is null and ${t.depositSettlementId} is null`),
    index('payouts_booking_idx').on(t.bookingId),
    index('payouts_host_idx').on(t.hostId, t.status),
    index('payouts_status_idx').on(t.status, t.releaseAt),
    index('payouts_due_idx').on(t.releaseAt).where(sql`${t.status} = 'scheduled'`),
  ],
);

/**
 * Signed money movements per host (satang); the balance is always the sum, never stored.
 * Append-only (trigger in migrations/0015). The unique indexes make every writer idempotent.
 */
export const hostLedgerEntries = pgTable(
  'host_ledger_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    hostId: uuid('host_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    kind: varchar('kind', { length: 20 }).$type<LedgerEntryKind>().notNull(),
    amount: integer('amount').notNull(),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'restrict' }),
    payoutId: uuid('payout_id').references(() => payouts.id, { onDelete: 'restrict' }),
    /** The admin whose action wrote it (payout sent), else null. */
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    check('host_ledger_entries_kind', sql`${t.kind} in ('stay_earning', 'stay_reversal', 'cancellation_fee', 'payout_sent', 'chargeback')`),
    index('host_ledger_entries_host_idx').on(t.hostId, t.createdAt),
    uniqueIndex('host_ledger_entries_once_per_payout').on(t.payoutId, t.kind).where(sql`${t.payoutId} is not null`),
    uniqueIndex('host_ledger_entries_one_fee').on(t.bookingId).where(sql`${t.kind} = 'cancellation_fee'`),
  ],
);
