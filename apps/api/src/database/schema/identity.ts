import type { HostIdDocument, IdentityRejectReason, IdentitySubmissionStatus } from '@hongwang/shared';
import { sql } from 'drizzle-orm';
import { check, date, index, pgTable, text, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { createdAt, tstz } from './types';
import { users } from './users';

/** Identity checks (M3). Files sit in private storage; the document number only as a keyed hash. */
export const kycSubmissions = pgTable(
  'kyc_submissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    documentType: varchar('document_type', { length: 20 }).$type<HostIdDocument>().notNull(),
    legalName: varchar('legal_name', { length: 120 }).notNull(),
    /** HMAC-SHA256 of the normalized number (KYC_HASH_SECRET): finds the same document on two accounts. */
    documentNumberHash: text('document_number_hash').notNull(),
    documentLast4: varchar('document_last4', { length: 4 }).notNull(),
    expiresOn: date('expires_on', { mode: 'string' }).notNull(),
    frontKey: text('front_key').notNull(),
    backKey: text('back_key'),
    selfieKey: text('selfie_key').notNull(),
    status: varchar('status', { length: 10 }).$type<IdentitySubmissionStatus>().notNull().default('pending'),
    rejectReason: varchar('reject_reason', { length: 20 }).$type<IdentityRejectReason>(),
    reviewerMessage: text('reviewer_message'),
    reviewedById: uuid('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: tstz('reviewed_at'),
    filesDeletedAt: tstz('files_deleted_at'),
    createdAt: createdAt(),
  },
  (t) => [
    check('kyc_submissions_status', sql`${t.status} in ('pending', 'approved', 'rejected')`),
    index('kyc_submissions_user_idx').on(t.userId, t.createdAt),
    index('kyc_submissions_status_idx').on(t.status, t.createdAt),
    index('kyc_submissions_hash_idx').on(t.documentNumberHash),
    // One waiting submission per person.
    uniqueIndex('kyc_submissions_one_pending').on(t.userId).where(sql`${t.status} = 'pending'`),
  ],
);
