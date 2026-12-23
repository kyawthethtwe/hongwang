import type { ReviewCategories } from '@hongwang/shared';
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { bookings } from './bookings';
import { reviewRoleEnum } from './enums';
import { listings } from './listings';
import { createdAt, tstz, updatedAt } from './types';
import { users } from './users';

/** One review per booking and side (design B4); visible to others only once `published_at` is set. */
export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    subjectId: uuid('subject_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    authorRole: reviewRoleEnum('author_role').notNull(),
    rating: integer('rating'),
    categories: jsonb('categories').$type<ReviewCategories>().notNull().default({}),
    publicText: text('public_text').notNull().default(''),
    privateNote: text('private_note').notNull().default(''),
    submittedAt: tstz('submitted_at'),
    publishedAt: tstz('published_at'),
    hiddenAt: tstz('hidden_at'),
    hiddenById: uuid('hidden_by_id').references(() => users.id, { onDelete: 'set null' }),
    hiddenReason: text('hidden_reason'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('reviews_booking_role_unique').on(t.bookingId, t.authorRole),
    index('reviews_listing_published_idx')
      .on(t.listingId, t.publishedAt)
      .where(sql`${t.authorRole} = 'guest' AND ${t.publishedAt} IS NOT NULL AND ${t.hiddenAt} IS NULL`),
    index('reviews_subject_idx').on(t.subjectId),
    check('reviews_rating_range', sql`${t.rating} IS NULL OR ${t.rating} BETWEEN 1 AND 5`),
    check('reviews_published_was_submitted', sql`${t.publishedAt} IS NULL OR (${t.submittedAt} IS NOT NULL AND ${t.rating} IS NOT NULL)`),
  ],
);
