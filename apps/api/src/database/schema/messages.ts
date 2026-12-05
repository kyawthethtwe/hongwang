import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, text, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { listings } from './listings';
import { createdAt, tstz } from './types';
import { users } from './users';

/** Inbox threads (B3): one per listing and guest; host_id is copied from the listing for CASL. */
export const messageThreads = pgTable(
  'message_threads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'restrict' }),
    guestId: uuid('guest_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    hostId: uuid('host_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    lastMessageAt: tstz('last_message_at'),
    guestLastReadAt: tstz('guest_last_read_at'),
    hostLastReadAt: tstz('host_last_read_at'),
    /** Last "new message" email to each side (one per 10 minutes). */
    guestNotifiedAt: tstz('guest_notified_at'),
    hostNotifiedAt: tstz('host_notified_at'),
    /** Reports, for the admin console (M3). */
    reportedAt: tstz('reported_at'),
    reportedById: uuid('reported_by_id').references(() => users.id, { onDelete: 'set null' }),
    reportReason: varchar('report_reason', { length: 500 }),
    reportResolvedAt: tstz('report_resolved_at'),
    reportResolvedById: uuid('report_resolved_by_id').references(() => users.id, { onDelete: 'set null' }),
    reportResolution: varchar('report_resolution', { length: 500 }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('message_threads_listing_guest_unique').on(t.listingId, t.guestId),
    index('message_threads_guest_idx').on(t.guestId, t.lastMessageAt),
    index('message_threads_host_idx').on(t.hostId, t.lastMessageAt),
    check('message_threads_not_own_listing', sql`${t.guestId} <> ${t.hostId}`),
  ],
);

/** `body_masked` has contact details replaced with '[hidden]'. */
export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    threadId: uuid('thread_id')
      .notNull()
      .references(() => messageThreads.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    body: text('body').notNull(),
    bodyMasked: text('body_masked').notNull(),
    hasMaskedContact: boolean('has_masked_contact').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index('messages_thread_idx').on(t.threadId, t.createdAt, t.id),
    check('messages_body_length', sql`char_length(${t.body}) between 1 and 2000`),
  ],
);
