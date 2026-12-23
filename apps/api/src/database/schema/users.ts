import type { DataExportStatus, HOST_RELATIONS, HOST_ROOM_COUNTS } from '@hongwang/shared';
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, uuid, varchar } from 'drizzle-orm/pg-core';
import { emailStatusEnum, kycStatusEnum, userRoleEnum, verificationKindEnum } from './enums';
import { citext, createdAt, tstz, updatedAt } from './types';

export interface HostProfile {
  relation?: (typeof HOST_RELATIONS)[number];
  roomCount?: (typeof HOST_ROOM_COUNTS)[number];
  onboardedAt?: string;
}

/**
 * One account type (whiteboard "Ownership, not roles"): anyone can be a guest and a host.
 * `role` is only 'user' or 'admin'. Hosting rights come from owning a listing.
 */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: citext('email').unique(),
    passwordHash: text('password_hash'),
    firstName: varchar('first_name', { length: 60 }).notNull(),
    lastName: varchar('last_name', { length: 60 }).notNull().default(''),
    emailVerifiedAt: tstz('email_verified_at'),
    googleId: text('google_id').unique(),
    avatarUrl: text('avatar_url'),
    about: text('about'),
    role: userRoleEnum('role').notNull().default('user'),
    kycStatus: kycStatusEnum('kyc_status').notNull().default('none'),
    hostProfile: jsonb('host_profile').$type<HostProfile>(),
    stripeCustomerId: text('stripe_customer_id'),
    lineOptIn: boolean('line_opt_in').notNull().default(false), // unused
    locale: varchar('locale', { length: 5 }).notNull().default('en'), // unused: the app is in English
    currency: varchar('currency', { length: 3 }).notNull().default('THB'), // unused: prices are always in baht
    timezone: varchar('timezone', { length: 40 }).notNull().default('Asia/Bangkok'), // unused: times are in Bangkok time
    passwordChangedAt: tstz('password_changed_at'),
    suspendedAt: tstz('suspended_at'),
    suspendedReason: text('suspended_reason'),
    deletedAt: tstz('deleted_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  // A deleted account keeps its row (bookings point at it) but not its email.
  (t) => [check('users_email_unless_deleted', sql`${t.email} is not null or ${t.deletedAt} is not null`)],
);

/** Refresh-token sessions ("Where you're signed in"). The refresh token is stored hashed. */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    refreshTokenHash: text('refresh_token_hash').notNull(),
    userAgent: text('user_agent'),
    ip: varchar('ip', { length: 64 }),
    createdAt: createdAt(),
    lastUsedAt: tstz('last_used_at').notNull().defaultNow(),
    expiresAt: tstz('expires_at').notNull(),
    revokedAt: tstz('revoked_at'),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

/** Email verification and password reset links. The token is stored hashed. */
export const verificationTokens = pgTable(
  'verification_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    kind: verificationKindEnum('kind').notNull(),
    /** The email address the link was sent to. */
    target: varchar('target', { length: 254 }).notNull(),
    tokenHash: text('token_hash').notNull(),
    attempts: integer('attempts').notNull().default(0), // unused since phone codes were removed
    expiresAt: tstz('expires_at').notNull(),
    consumedAt: tstz('consumed_at'),
    createdAt: createdAt(),
  },
  (t) => [index('verification_tokens_lookup_idx').on(t.kind, t.target)],
);

export const notificationPreferences = pgTable(
  'notification_preferences',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    event: varchar('event', { length: 40 }).notNull(),
    channel: varchar('channel', { length: 10 }).notNull(),
    enabled: boolean('enabled').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.event, t.channel] })],
);

/** "Download your data" requests. The ZIP is deleted after 7 days; the row stays, to limit requests to one a day. */
export const dataExports = pgTable(
  'data_exports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 10 }).$type<DataExportStatus>().notNull().default('preparing'),
    /** Private storage; null until ready and after the file is deleted. */
    fileKey: text('file_key'),
    size: integer('size'),
    expiresAt: tstz('expires_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('data_exports_user_idx').on(t.userId, t.createdAt),
    index('data_exports_expiry_idx').on(t.expiresAt).where(sql`${t.fileKey} is not null`),
  ],
);

export const emailLog = pgTable(
  'email_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    to: varchar('to', { length: 254 }).notNull(),
    template: varchar('template', { length: 60 }).notNull(),
    status: emailStatusEnum('status').notNull().default('queued'),
    error: text('error'),
    providerMessageId: text('provider_message_id'),
    jobId: text('job_id'),
    createdAt: createdAt(),
    sentAt: tstz('sent_at'),
  },
  (t) => [
    index('email_log_user_idx').on(t.userId),
    // EmailLogRepository looks up a job's row by job_id and created_at on every run.
    index('email_log_job_idx').on(t.jobId, t.createdAt).where(sql`${t.jobId} is not null`),
  ],
);
