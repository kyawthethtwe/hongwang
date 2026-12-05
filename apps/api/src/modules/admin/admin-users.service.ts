import type { AdminUserDetailDto, AdminUserDto, SuspendUserInput } from '@hongwang/shared';
import { Injectable } from '@nestjs/common';
import { and, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { AbilityFactory, assertCan } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { conflict, notFound } from '../../common/errors';
import { iso, shortName } from '../../common/mappers';
import { InjectDb, type Database, type DbOrTx } from '../../database/database.module';
import { bookings, listings, users } from '../../database/schema';
import { SessionsService } from '../users/sessions.service';
import { recordAudit } from './audit';

type UserRow = typeof users.$inferSelect;

const hostsListings = sql<boolean>`(users.host_profile IS NOT NULL OR EXISTS (SELECT 1 FROM listings hl WHERE hl.host_id = users.id))`;

function toAdminUser(u: UserRow, isHost: boolean): AdminUserDto {
  return {
    id: u.id,
    name: shortName(u.firstName, u.lastName),
    email: u.email,
    phone: u.phone,
    roles: ['guest', ...(isHost ? (['host'] as const) : []), ...(u.role === 'admin' ? (['admin'] as const) : [])],
    kycStatus: u.kycStatus,
    status: u.deletedAt ? 'deleted' : u.suspendedAt ? 'suspended' : 'active',
    suspendedAt: iso(u.suspendedAt),
    suspendedReason: u.suspendedReason,
    joinedAt: u.createdAt.toISOString(),
  };
}

/** Owner: Admin module. Users tab (design D1): search, details, suspend and reinstate. */
@Injectable()
export class AdminUsersService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly abilities: AbilityFactory,
    private readonly sessions: SessionsService,
  ) {}

  /** Name, email, phone or booking ref; the newest 50 without a query. */
  async search(admin: AuthUser, q?: string): Promise<AdminUserDto[]> {
    assertCan(this.abilities.for(admin), 'moderate', 'User');
    const term = q?.trim();
    const like = term ? `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : '';
    const rows = await this.db
      .select({ u: users, isHost: hostsListings })
      .from(users)
      .where(
        term
          ? or(
              ilike(sql`${users.firstName} || ' ' || ${users.lastName}`, like),
              ilike(users.email, like),
              eq(users.phone, term),
              sql`EXISTS (SELECT 1 FROM bookings b WHERE b.ref = ${term.toUpperCase()} AND (b.guest_id = ${users.id} OR b.host_id = ${users.id}))`,
            )
          : undefined,
      )
      .orderBy(desc(users.createdAt))
      .limit(50);
    return rows.map((r) => toAdminUser(r.u, r.isHost));
  }

  async detail(admin: AuthUser, id: string): Promise<AdminUserDetailDto> {
    assertCan(this.abilities.for(admin), 'moderate', 'User');
    const [row] = await this.db.select({ u: users, isHost: hostsListings }).from(users).where(eq(users.id, id)).limit(1);
    if (!row) throw notFound('User');
    const own = await this.db
      .select({ id: listings.id, title: listings.title, status: listings.status })
      .from(listings)
      .where(and(eq(listings.hostId, id), isNull(listings.deletedAt)))
      .orderBy(desc(listings.createdAt));
    const stays = await this.db
      .select({ b: bookings, listingTitle: listings.title })
      .from(bookings)
      .innerJoin(listings, eq(listings.id, bookings.listingId))
      .where(or(eq(bookings.guestId, id), eq(bookings.hostId, id)))
      .orderBy(desc(bookings.checkIn))
      .limit(30);
    return {
      ...toAdminUser(row.u, row.isHost),
      listings: own,
      bookings: stays.map(({ b, listingTitle }) => ({
        id: b.id,
        ref: b.ref,
        status: b.status,
        role: b.guestId === id ? ('guest' as const) : ('host' as const),
        listingTitle,
        checkIn: b.checkIn,
        checkOut: b.checkOut,
      })),
    };
  }

  /** Signs them out everywhere at once and pauses their live listings (they turn them back on). */
  async suspend(admin: AuthUser, id: string, input: SuspendUserInput, now = new Date()): Promise<AdminUserDto> {
    await this.db.transaction(async (tx) => {
      const u = await this.loadForModeration(tx, admin, id);
      if (u.deletedAt) throw conflict('This account is deleted.');
      if (u.suspendedAt) throw conflict('This account is already suspended.');
      await tx.update(users).set({ suspendedAt: now, suspendedReason: input.reason, updatedAt: now }).where(eq(users.id, id));
      await this.sessions.revokeAll(id, {}, tx);
      const paused = await tx
        .update(listings)
        .set({ status: 'paused', updatedAt: now })
        .where(and(eq(listings.hostId, id), eq(listings.status, 'published'), isNull(listings.deletedAt)))
        .returning({ id: listings.id, title: listings.title });
      await recordAudit(tx, admin.id, {
        action: 'user.suspend',
        targetType: 'user',
        targetId: id,
        targetLabel: shortName(u.firstName, u.lastName),
        before: { status: 'active' },
        after: { status: 'suspended', pausedListings: paused },
        note: input.reason,
      });
    });
    return this.one(id);
  }

  async unsuspend(admin: AuthUser, id: string, now = new Date()): Promise<AdminUserDto> {
    await this.db.transaction(async (tx) => {
      const u = await this.loadForModeration(tx, admin, id);
      if (!u.suspendedAt) throw conflict('This account isn’t suspended.');
      await tx.update(users).set({ suspendedAt: null, suspendedReason: null, updatedAt: now }).where(eq(users.id, id));
      await recordAudit(tx, admin.id, {
        action: 'user.unsuspend',
        targetType: 'user',
        targetId: id,
        targetLabel: shortName(u.firstName, u.lastName),
        before: { status: 'suspended', reason: u.suspendedReason },
        after: { status: 'active' },
      });
    });
    return this.one(id);
  }

  private async loadForModeration(tx: DbOrTx, admin: AuthUser, id: string) {
    const [u] = await tx.select().from(users).where(eq(users.id, id)).for('update').limit(1);
    if (!u) throw notFound('User');
    // CASL: admins only, and not on another admin (or themselves).
    assertCan(this.abilities.for(admin), 'moderate', 'User', { id: u.id, role: u.role }, 'Admins can’t be suspended from the console.');
    return u;
  }

  private async one(id: string): Promise<AdminUserDto> {
    const [row] = await this.db.select({ u: users, isHost: hostsListings }).from(users).where(eq(users.id, id)).limit(1);
    return toAdminUser(row!.u, row!.isHost);
  }
}
