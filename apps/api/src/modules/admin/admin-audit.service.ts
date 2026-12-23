import type { AdminSummaryDto, AuditEntryDto, AuditQuery, Page } from '@hongwang/shared';
import { Injectable } from '@nestjs/common';
import { and, desc, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { AbilityFactory, assertCan } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { decodeTimeCursor, encodeTimeCursor } from '../../common/cursor';
import { shortName } from '../../common/mappers';
import { InjectDb, type Database } from '../../database/database.module';
import { adminAuditLog, disputes, hostPayoutAccounts, kycSubmissions, listings, messageThreads, payouts, users } from '../../database/schema';

/** Owner: Admin module. The audit log (newest first) and the tab counts. */
@Injectable()
export class AdminAuditService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly abilities: AbilityFactory,
  ) {}

  async list(admin: AuthUser, q: AuditQuery): Promise<Page<AuditEntryDto>> {
    assertCan(this.abilities.for(admin), 'read', 'AuditLog');
    const limit = Number(q.limit ?? 50);
    const cursor = decodeTimeCursor(q.cursor);
    const rows = await this.db
      .select({ a: adminAuditLog, firstName: users.firstName, lastName: users.lastName })
      .from(adminAuditLog)
      .innerJoin(users, eq(users.id, adminAuditLog.adminId))
      .where(
        cursor
          ? or(lt(adminAuditLog.createdAt, cursor.at), and(eq(adminAuditLog.createdAt, cursor.at), lt(adminAuditLog.id, cursor.id)))
          : undefined,
      )
      .orderBy(desc(adminAuditLog.createdAt), desc(adminAuditLog.id))
      .limit(limit + 1);
    const page = rows.slice(0, limit);
    return {
      items: page.map(({ a, firstName, lastName }) => ({
        id: a.id,
        admin: { id: a.adminId, name: shortName(firstName, lastName) },
        action: a.action,
        targetType: a.targetType,
        targetId: a.targetId,
        targetLabel: a.targetLabel,
        note: a.note,
        createdAt: a.createdAt.toISOString(),
      })),
      nextCursor: rows.length > limit ? encodeTimeCursor(page.at(-1)!.a.createdAt, page.at(-1)!.a.id) : null,
    };
  }

  async summary(admin: AuthUser): Promise<AdminSummaryDto> {
    assertCan(this.abilities.for(admin), 'read', 'AuditLog');
    const count = sql<number>`count(*)::int`;
    const [l] = await this.db.select({ n: count }).from(listings).where(and(eq(listings.status, 'in_review'), isNull(listings.deletedAt)));
    const [r] = await this.db
      .select({ n: count })
      .from(messageThreads)
      .where(and(isNotNull(messageThreads.reportedAt), isNull(messageThreads.reportResolvedAt)));
    const [k] = await this.db.select({ n: count }).from(kycSubmissions).where(eq(kycSubmissions.status, 'pending'));
    const [p] = await this.db.select({ n: count }).from(payouts).where(eq(payouts.status, 'released'));
    const [a] = await this.db.select({ n: count }).from(hostPayoutAccounts).where(eq(hostPayoutAccounts.status, 'pending'));
    const [d] = await this.db.select({ n: count }).from(disputes).where(eq(disputes.status, 'open'));
    return {
      identityChecks: k?.n ?? 0,
      listingsInReview: l?.n ?? 0,
      openReports: r?.n ?? 0,
      payoutsToSend: p?.n ?? 0,
      payoutAccountsToCheck: a?.n ?? 0,
      openDisputes: d?.n ?? 0,
    };
  }
}
