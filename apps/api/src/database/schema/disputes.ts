import type { DisputeDecision, DisputeReason, DisputeSource, DisputeStatus } from '@hongwang/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, text, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { bookings } from './bookings';
import { createdAt, tstz, updatedAt } from './types';
import { users } from './users';

/** A guest's problem report or a card chargeback (the payout is `on_hold` while open), or a deposit the guest doesn't agree on. */
export const disputes = pgTable(
  'disputes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Shown as DP-1001, DP-1002 ... */
    number: integer('number').generatedAlwaysAsIdentity({ startWith: 1001 }).notNull().unique(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    source: varchar('source', { length: 12 }).$type<DisputeSource>().notNull(),
    status: varchar('status', { length: 10 }).$type<DisputeStatus>().notNull().default('open'),
    openedById: uuid('opened_by_id').references(() => users.id, { onDelete: 'set null' }),
    reason: varchar('reason', { length: 20 }).$type<DisputeReason>(),
    description: text('description'),
    /** Private storage keys of the guest's photos. */
    photoKeys: jsonb('photo_keys').$type<string[]>().notNull().default([]),
    stripeDisputeId: text('stripe_dispute_id').unique(),
    disputedAmount: integer('disputed_amount'),
    decision: varchar('decision', { length: 10 }).$type<DisputeDecision>(),
    refundedNights: integer('refunded_nights'),
    refundedCleaning: boolean('refunded_cleaning'),
    refundAmount: integer('refund_amount'),
    hostAmount: integer('host_amount'),
    note: text('note'),
    decidedById: uuid('decided_by_id').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: tstz('decided_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('disputes_source', sql`${t.source} in ('guest', 'chargeback', 'deposit')`),
    check('disputes_status', sql`${t.status} in ('open', 'decided')`),
    check('disputes_decision', sql`${t.decision} is null or ${t.decision} in ('full', 'partial', 'none')`),
    check('disputes_decided', sql`(${t.status} = 'decided') = (${t.decision} is not null)`),
    uniqueIndex('disputes_one_guest_report').on(t.bookingId).where(sql`${t.source} = 'guest'`),
    index('disputes_booking_idx').on(t.bookingId),
    index('disputes_status_idx').on(t.status, t.createdAt),
  ],
);
