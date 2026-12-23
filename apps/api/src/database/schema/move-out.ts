import type { DepositAnswer, DepositStatus, ExtensionStatus, Satang } from '@hongwang/shared';
import { sql } from 'drizzle-orm';
import { check, date, index, integer, jsonb, pgTable, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { bookings } from './bookings';
import { createdAt, tstz, updatedAt } from './types';

/** A monthly guest's request to stay longer (M5 batch 3); the host has 24 hours, one pending per booking. */
export const stayExtensions = pgTable(
  'stay_extensions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    months: integer('months').notNull(),
    newCheckOut: date('new_check_out', { mode: 'string' }).notNull(),
    status: varchar('status', { length: 10 }).$type<ExtensionStatus>().notNull().default('pending'),
    expiresAt: tstz('expires_at').notNull(),
    answeredAt: tstz('answered_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('stay_extensions_status', sql`${t.status} in ('pending', 'accepted', 'declined', 'expired', 'withdrawn')`),
    check('stay_extensions_months', sql`${t.months} >= 1`),
    uniqueIndex('stay_extensions_one_pending').on(t.bookingId).where(sql`${t.status} = 'pending'`),
    index('stay_extensions_booking_idx').on(t.bookingId, t.createdAt),
    index('stay_extensions_expiry_idx').on(t.expiresAt).where(sql`${t.status} = 'pending'`),
  ],
);

/** One damage item; `photoKeys` are private storage keys. */
export interface DepositItem {
  label: string;
  amount: Satang;
  reason: string;
  photoKeys: string[];
}

/** What happens to a monthly stay's deposit, one per booking, opened on move-out day (M5 batch 3). */
export const depositSettlements = pgTable(
  'deposit_settlements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .unique()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    status: varchar('status', { length: 10 }).$type<DepositStatus>().notNull().default('open'),
    /** The host's last day to send items, then the guest's last day to answer. */
    sendBy: date('send_by', { mode: 'string' }).notNull(),
    respondBy: date('respond_by', { mode: 'string' }),
    items: jsonb('items').$type<DepositItem[]>().notNull().default([]),
    sentAt: tstz('sent_at'),
    answer: varchar('answer', { length: 10 }).$type<DepositAnswer>(),
    answeredAt: tstz('answered_at'),
    // once settled (satang)
    kept: integer('kept'),
    refunded: integer('refunded'),
    settledAt: tstz('settled_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('deposit_settlements_status', sql`${t.status} in ('open', 'proposed', 'disputed', 'settled')`),
    check('deposit_settlements_answer', sql`${t.answer} is null or ${t.answer} in ('agreed', 'no_answer', 'disputed')`),
    check(
      'deposit_settlements_settled',
      sql`(${t.status} = 'settled') = (${t.settledAt} is not null and ${t.kept} is not null and ${t.refunded} is not null)`,
    ),
    index('deposit_settlements_open_idx').on(t.status, t.sendBy).where(sql`${t.status} <> 'settled'`),
  ],
);
