import {
  IDENTITY_FILES,
  IDENTITY_REJECT_REASON_HOST_TEXT,
  IDENTITY_REJECT_REASON_LABELS,
  todayInBangkok,
  type AdminIdentityDetailDto,
  type EmailTemplate,
  type EmailTemplateData,
  type AdminIdentityQueueItemDto,
  type RejectIdentityInput,
} from '@hongwang/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, desc, eq, isNull, lt, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { AbilityFactory, assertCan } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { conflict, notFound } from '../../common/errors';
import { shortName } from '../../common/mappers';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database } from '../../database/database.module';
import { kycSubmissions, listings, users } from '../../database/schema';
import { StorageService } from '../../infra/storage/storage.service';
import { accountSummary, identityChecks, type KycSubmissionRow } from '../identity/identity-core';
import { NotificationsService } from '../notifications/notifications.service';
import { recordAudit } from './audit';

const RECENT_DECISIONS = 20;
const reviewer = alias(users, 'reviewer');

/** Owner: Admin module. "Identity checks" (design D1): look at the photos, approve or ask to retake. */
@Injectable()
export class AdminIdentityService {
  private readonly logger = new Logger(AdminIdentityService.name);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly abilities: AbilityFactory,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Waiting, oldest first; then the latest decisions. */
  async queue(admin: AuthUser): Promise<AdminIdentityQueueItemDto[]> {
    assertCan(this.abilities.for(admin), 'moderate', 'Identity');
    const cols = { s: kycSubmissions, firstName: users.firstName, lastName: users.lastName, resubmitted: this.resubmitted() };
    const base = () => this.db.select(cols).from(kycSubmissions).innerJoin(users, eq(users.id, kycSubmissions.userId));
    const waiting = await base().where(eq(kycSubmissions.status, 'pending')).orderBy(asc(kycSubmissions.createdAt)).limit(200);
    const decided = await base().where(ne(kycSubmissions.status, 'pending')).orderBy(desc(kycSubmissions.reviewedAt)).limit(RECENT_DECISIONS);
    return [...waiting, ...decided].map((r) => toQueueItem(r.s, shortName(r.firstName, r.lastName), r.resubmitted));
  }

  async detail(admin: AuthUser, id: string, now = new Date()): Promise<AdminIdentityDetailDto> {
    assertCan(this.abilities.for(admin), 'moderate', 'Identity');
    const [row] = await this.db
      .select({ s: kycSubmissions, u: users, reviewerFirst: reviewer.firstName, reviewerLast: reviewer.lastName, resubmitted: this.resubmitted() })
      .from(kycSubmissions)
      .innerJoin(users, eq(users.id, kycSubmissions.userId))
      .leftJoin(reviewer, eq(reviewer.id, kycSubmissions.reviewedById))
      .where(eq(kycSubmissions.id, id))
      .limit(1);
    if (!row) throw notFound('Identity check');
    const { s, u } = row;
    const own = await this.db
      .select({ status: listings.status })
      .from(listings)
      .where(and(eq(listings.hostId, u.id), isNull(listings.deletedAt)));
    const [previous] = await this.db
      .select()
      .from(kycSubmissions)
      .where(and(eq(kycSubmissions.userId, u.id), eq(kycSubmissions.status, 'rejected'), lt(kycSubmissions.createdAt, s.createdAt)))
      .orderBy(desc(kycSubmissions.createdAt))
      .limit(1);
    const sameDocument = await this.db
      .selectDistinctOn([users.id], { firstName: users.firstName, lastName: users.lastName, suspendedAt: users.suspendedAt })
      .from(kycSubmissions)
      .innerJoin(users, eq(users.id, kycSubmissions.userId))
      .where(and(eq(kycSubmissions.documentNumberHash, s.documentNumberHash), ne(kycSubmissions.userId, u.id)));
    const keys = { front: s.frontKey, back: s.backKey, selfie: s.selfieKey };
    const files = s.filesDeletedAt
      ? []
      : await Promise.all(
          IDENTITY_FILES[s.documentType]
            .filter((f) => keys[f.kind])
            .map(async (f) => ({ kind: f.kind, label: f.label.replace(/\b(your|the) /, ''), url: await this.storage.privateReadUrl(keys[f.kind]!) })),
        );
    return {
      ...toQueueItem(s, shortName(u.firstName, u.lastName), row.resubmitted),
      account: accountSummary(u.createdAt, own.map((l) => l.status), !!u.phoneVerifiedAt, now),
      kycStatus: u.kycStatus,
      legalName: s.legalName,
      documentLast4: s.documentLast4,
      expiresOn: s.expiresOn,
      files,
      filesDeletedAt: s.filesDeletedAt?.toISOString() ?? null,
      previous: previous?.rejectReason
        ? { reason: previous.rejectReason, message: previous.reviewerMessage, reviewedAt: previous.reviewedAt!.toISOString() }
        : null,
      checks: identityChecks({
        documentType: s.documentType,
        legalName: s.legalName,
        expiresOn: s.expiresOn,
        account: u,
        today: todayInBangkok(now),
        sameDocument: sameDocument.map((o) => ({ name: shortName(o.firstName, o.lastName), suspended: !!o.suspendedAt })),
      }),
      rejectReason: s.rejectReason,
      message: s.reviewerMessage,
      reviewedBy: s.reviewedById ? { id: s.reviewedById, name: shortName(row.reviewerFirst ?? '', row.reviewerLast ?? '') } : null,
      reviewedAt: s.reviewedAt?.toISOString() ?? null,
    };
  }

  async approve(admin: AuthUser, id: string, now = new Date()): Promise<AdminIdentityDetailDto> {
    const host = await this.decide(admin, id, now, { status: 'approved', kycStatus: 'verified' });
    await this.email(host, 'identity-approved', { firstName: host.firstName, listingsUrl: `${this.web()}/host/listings` });
    return this.detail(admin, id, now);
  }

  async reject(admin: AuthUser, id: string, input: RejectIdentityInput, now = new Date()): Promise<AdminIdentityDetailDto> {
    const message = input.message?.trim() || null;
    const host = await this.decide(admin, id, now, { status: 'rejected', kycStatus: 'rejected', reason: input.reason, message });
    await this.email(host, 'identity-rejected', {
      firstName: host.firstName,
      reason: IDENTITY_REJECT_REASON_HOST_TEXT[input.reason],
      // A fraud note is for the trust team, not the host.
      message: input.reason === 'fraud' ? null : message,
      canRetry: input.reason !== 'fraud',
      retakeUrl: `${this.web()}/host/onboarding`,
    });
    return this.detail(admin, id, now);
  }

  private async decide(
    admin: AuthUser,
    id: string,
    now: Date,
    d: { status: 'approved' | 'rejected'; kycStatus: 'verified' | 'rejected'; reason?: RejectIdentityInput['reason']; message?: string | null },
  ) {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ s: kycSubmissions, u: users })
        .from(kycSubmissions)
        .innerJoin(users, eq(users.id, kycSubmissions.userId))
        .where(eq(kycSubmissions.id, id))
        .for('update')
        .limit(1);
      if (!row) throw notFound('Identity check');
      assertCan(this.abilities.for(admin), 'moderate', 'Identity', { userId: row.s.userId }, 'You can’t review your own identity check.');
      if (row.s.status !== 'pending') throw conflict('This identity check was already decided.');
      if (row.u.deletedAt) throw conflict('This account is deleted.');
      await tx
        .update(kycSubmissions)
        .set({ status: d.status, rejectReason: d.reason ?? null, reviewerMessage: d.message ?? null, reviewedById: admin.id, reviewedAt: now })
        .where(eq(kycSubmissions.id, id));
      await tx.update(users).set({ kycStatus: d.kycStatus, updatedAt: now }).where(eq(users.id, row.u.id));
      await recordAudit(tx, admin.id, {
        action: d.status === 'approved' ? 'identity.approve' : 'identity.reject',
        targetType: 'user',
        targetId: row.u.id,
        targetLabel: shortName(row.u.firstName, row.u.lastName),
        before: { kycStatus: row.u.kycStatus },
        after: { kycStatus: d.kycStatus, submissionId: id },
        note: d.reason ? [IDENTITY_REJECT_REASON_LABELS[d.reason], d.message].filter(Boolean).join(': ') : null,
      });
      return row.u;
    });
  }

  private async email<T extends EmailTemplate>(host: { id: string; email: string | null; deletedAt: Date | null }, template: T, data: EmailTemplateData[T]) {
    if (!host.email || host.deletedAt) return;
    await this.notifications
      .sendEmail({ template, to: host.email, userId: host.id, data })
      .catch((err: unknown) => this.logger.warn(`Identity email not queued: ${String(err)}`));
  }

  private web() {
    return this.env.WEB_ORIGIN.replace(/\/$/, '');
  }

  /** An earlier rejected submission from the same person. */
  private resubmitted() {
    return sql<boolean>`EXISTS (SELECT 1 FROM kyc_submissions prev WHERE prev.user_id = kyc_submissions.user_id AND prev.status = 'rejected' AND prev.created_at < kyc_submissions.created_at)`;
  }
}

function toQueueItem(s: KycSubmissionRow, name: string, resubmitted: boolean): AdminIdentityQueueItemDto {
  return { id: s.id, user: { id: s.userId, name }, documentType: s.documentType, status: s.status, submittedAt: s.createdAt.toISOString(), resubmitted };
}
