import type { IsoDate, Satang } from '@hongwang/shared';
import { integer, jsonb, pgTable, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { bookings, payments } from './bookings';
import { createdAt } from './types';

/** What the receipt says, copied when the payment succeeded so later edits don't change it. */
export interface ReceiptDetails {
  ref: string;
  guestName: string;
  listingTitle: string;
  area: string;
  /** The stay's dates, or the month this rent covers. */
  period: { kind: 'stay' | 'month'; start: IsoDate; end: IsoDate };
  lines: { label: string; amount: Satang }[];
  total: Satang;
  paidWith: string;
  paidAt: string;
  /** Simulated, or paid with Stripe test keys. */
  test: boolean;
}

/** One per payment: the checkout payment (seq 1) and each later month. Refunds are read from the payment. */
export const receipts = pgTable(
  'receipts',
  {
    paymentId: uuid('payment_id')
      .primaryKey()
      .references(() => payments.id, { onDelete: 'restrict' }),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'restrict' }),
    seq: integer('seq').notNull(),
    details: jsonb('details').$type<ReceiptDetails>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('receipts_booking_seq').on(t.bookingId, t.seq)],
);
