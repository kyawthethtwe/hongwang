import type { AdminReportDetailDto, AdminReportDto, ResolveReportInput } from '@hongwang/shared';
import { Injectable } from '@nestjs/common';
import { asc, desc, eq, isNotNull, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { AbilityFactory, assertCan } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { conflict, notFound } from '../../common/errors';
import { iso, shortName } from '../../common/mappers';
import { InjectDb, type Database } from '../../database/database.module';
import { listings, messages, messageThreads, users } from '../../database/schema';
import { recordAudit } from './audit';

const guest = alias(users, 'guest');
const host = alias(users, 'host');
const reporter = alias(users, 'reporter');
const resolver = alias(users, 'resolver');
const person = (u: { id: string | null; firstName: string | null; lastName: string | null } | null) =>
  u?.id ? { id: u.id, name: shortName(u.firstName ?? '', u.lastName ?? '') } : null;

/** Owner: Admin module. Reported conversations (inbox "Report"); admins read the original text. */
@Injectable()
export class AdminReportsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly abilities: AbilityFactory,
  ) {}

  private select(where: SQL) {
    return this.db
      .select({
        t: messageThreads,
        listingTitle: listings.title,
        guest: { id: guest.id, firstName: guest.firstName, lastName: guest.lastName },
        host: { id: host.id, firstName: host.firstName, lastName: host.lastName },
        reporter: { id: reporter.id, firstName: reporter.firstName, lastName: reporter.lastName },
        resolver: { id: resolver.id, firstName: resolver.firstName, lastName: resolver.lastName },
      })
      .from(messageThreads)
      .innerJoin(listings, eq(listings.id, messageThreads.listingId))
      .innerJoin(guest, eq(guest.id, messageThreads.guestId))
      .innerJoin(host, eq(host.id, messageThreads.hostId))
      .leftJoin(reporter, eq(reporter.id, messageThreads.reportedById))
      .leftJoin(resolver, eq(resolver.id, messageThreads.reportResolvedById))
      .where(where);
  }

  private toDto(r: Awaited<ReturnType<AdminReportsService['select']>>[number]): AdminReportDto {
    return {
      threadId: r.t.id,
      listing: { id: r.t.listingId, title: r.listingTitle },
      guest: person(r.guest)!,
      host: person(r.host)!,
      reportedBy: person(r.reporter) ?? { id: '', name: 'Deleted user' },
      reason: r.t.reportReason ?? '',
      reportedAt: iso(r.t.reportedAt)!,
      resolvedAt: iso(r.t.reportResolvedAt),
      resolvedBy: person(r.resolver),
      resolution: r.t.reportResolution,
    };
  }

  /** Open reports first, then the newest. */
  async list(admin: AuthUser): Promise<AdminReportDto[]> {
    assertCan(this.abilities.for(admin), 'moderate', 'Thread');
    const rows = await this.select(isNotNull(messageThreads.reportedAt))
      .orderBy(sql`${messageThreads.reportResolvedAt} IS NULL DESC`, desc(messageThreads.reportedAt))
      .limit(200);
    return rows.map((r) => this.toDto(r));
  }

  async detail(admin: AuthUser, threadId: string): Promise<AdminReportDetailDto> {
    assertCan(this.abilities.for(admin), 'moderate', 'Thread');
    const [row] = await this.select(eq(messageThreads.id, threadId)).limit(1);
    if (!row?.t.reportedAt) throw notFound('Report');
    const msgs = await this.db.select().from(messages).where(eq(messages.threadId, threadId)).orderBy(asc(messages.createdAt), asc(messages.id));
    return {
      ...this.toDto(row),
      messages: msgs.map((m) => ({
        id: m.id,
        sender: m.senderId === row.t.guestId ? ('guest' as const) : ('host' as const),
        body: m.body,
        hadContact: m.hasMaskedContact,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }

  async resolve(admin: AuthUser, threadId: string, input: ResolveReportInput, now = new Date()): Promise<AdminReportDto> {
    assertCan(this.abilities.for(admin), 'moderate', 'Thread');
    await this.db.transaction(async (tx) => {
      const [t] = await tx.select().from(messageThreads).where(eq(messageThreads.id, threadId)).for('update').limit(1);
      if (!t?.reportedAt) throw notFound('Report');
      if (t.reportResolvedAt) throw conflict('This report is already resolved.');
      await tx
        .update(messageThreads)
        .set({ reportResolvedAt: now, reportResolvedById: admin.id, reportResolution: input.note })
        .where(eq(messageThreads.id, threadId));
      const [l] = await tx.select({ title: listings.title }).from(listings).where(eq(listings.id, t.listingId));
      await recordAudit(tx, admin.id, {
        action: 'report.resolve',
        targetType: 'thread',
        targetId: threadId,
        targetLabel: `Conversation about ${l?.title ?? 'a listing'}`,
        note: input.note,
      });
    });
    const [row] = await this.select(eq(messageThreads.id, threadId)).limit(1);
    return this.toDto(row!);
  }
}
