import {
  ERROR_CODES,
  formatTHB,
  type AdminListingDetailDto,
  type AdminListingQueueItemDto,
  type ContactFlagDto,
  type RequestChangesInput,
  type ReviewCheckDto,
} from '@hongwang/shared';
import { findContacts } from '@hongwang/shared/mask';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, isNull, ne, sql } from 'drizzle-orm';
import { AbilityFactory, assertCan } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { conflict, notFound } from '../../common/errors';
import { shortName } from '../../common/mappers';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database } from '../../database/database.module';
import { listingPhotos, listings, users } from '../../database/schema';
import { ListingsService } from '../listings/listings.service';
import { NotificationsService } from '../notifications/notifications.service';
import { recordAudit } from './audit';

type ListingRow = typeof listings.$inferSelect;

const MIN_PHOTOS = 5;

export function contactFlags(l: Pick<ListingRow, 'title' | 'description' | 'houseRules'>): ContactFlagDto[] {
  const of = (field: ContactFlagDto['field'], text: string | null | undefined) => findContacts(text ?? '').map((r) => ({ field, ...r }));
  return [...of('title', l.title), ...of('description', l.description), ...of('houseRules', l.houseRules?.notes)];
}

export function reviewChecks(
  l: Pick<ListingRow, 'area' | 'basePrice'>,
  flags: ContactFlagDto[],
  photoCount: number,
  hostVerified: boolean,
  areaAverage: number | null,
): ReviewCheckDto[] {
  const fields = [...new Set(flags.map((f) => (f.field === 'houseRules' ? 'house rules' : f.field)))];
  const checks: ReviewCheckDto[] = [
    flags.length ? { tone: 'bad', label: `Contact details in the ${fields.join(' and ')}` } : { tone: 'ok', label: 'No contact details found' },
    photoCount >= MIN_PHOTOS
      ? { tone: 'ok', label: `${photoCount} photos, at least ${MIN_PHOTOS} needed` }
      : { tone: 'bad', label: `Only ${photoCount} photo${photoCount === 1 ? '' : 's'}, at least ${MIN_PHOTOS} needed` },
    hostVerified ? { tone: 'ok', label: 'Host identity verified' } : { tone: 'warn', label: 'Host identity not verified yet' },
  ];
  if (areaAverage) {
    const far = l.basePrice < areaAverage * 0.5 || l.basePrice > areaAverage * 2;
    checks.push(
      far
        ? { tone: 'warn', label: `Price is far from the usual ${formatTHB(Math.round(areaAverage))} a night in ${l.area}` }
        : { tone: 'ok', label: `Price is in the usual range for ${l.area}` },
    );
  }
  return checks;
}

/** Owner: Admin module. The listing review queue (design D1, "Listing reviews"). */
@Injectable()
export class AdminListingsService {
  private readonly logger = new Logger(AdminListingsService.name);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly abilities: AbilityFactory,
    private readonly listingsService: ListingsService,
    private readonly notifications: NotificationsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async queue(admin: AuthUser): Promise<AdminListingQueueItemDto[]> {
    assertCan(this.abilities.for(admin), 'moderate', 'Listing');
    const rows = await this.db
      .select({ l: listings, firstName: users.firstName, lastName: users.lastName, kycStatus: users.kycStatus })
      .from(listings)
      .innerJoin(users, eq(users.id, listings.hostId))
      .where(and(eq(listings.status, 'in_review'), isNull(listings.deletedAt)))
      .orderBy(asc(listings.submittedAt))
      .limit(200);
    return rows.map(({ l, firstName, lastName, kycStatus }) => ({
      id: l.id,
      title: l.title,
      status: l.status,
      host: { id: l.hostId, name: shortName(firstName, lastName), kycStatus },
      submittedAt: l.submittedAt?.toISOString() ?? null,
      contactFlags: contactFlags(l).length,
      resubmitted: !!l.reviewSnapshot,
    }));
  }

  async detail(admin: AuthUser, id: string): Promise<AdminListingDetailDto> {
    assertCan(this.abilities.for(admin), 'moderate', 'Listing');
    const [row] = await this.db
      .select({ l: listings, host: users })
      .from(listings)
      .innerJoin(users, eq(users.id, listings.hostId))
      .where(and(eq(listings.id, id), isNull(listings.deletedAt)))
      .limit(1);
    if (!row) throw notFound('Listing');
    const { l, host } = row;
    const photos = await this.db
      .select({ url: listingPhotos.url, caption: listingPhotos.caption })
      .from(listingPhotos)
      .where(eq(listingPhotos.listingId, id))
      .orderBy(asc(listingPhotos.position));
    const [avg] = await this.db
      .select({ v: sql<number | null>`avg(${listings.basePrice})::float8` })
      .from(listings)
      .where(and(eq(listings.area, l.area), eq(listings.status, 'published'), ne(listings.id, id), isNull(listings.deletedAt)));
    const flags = contactFlags(l);
    const verified = host.kycStatus === 'verified';
    return {
      id: l.id,
      title: l.title,
      status: l.status,
      description: l.description,
      houseRulesNote: l.houseRules?.notes ?? '',
      roomType: l.roomType,
      propertyType: l.propertyType,
      area: l.area,
      district: l.district ?? '',
      basePrice: l.basePrice,
      maxGuests: l.maxGuests,
      photos,
      host: { id: host.id, name: shortName(host.firstName, host.lastName), email: host.email, kycStatus: host.kycStatus, joinedAt: host.createdAt.toISOString() },
      submittedAt: l.submittedAt?.toISOString() ?? null,
      reviewNote: l.reviewNote,
      previous: l.reviewSnapshot,
      contactFlags: flags,
      checks: reviewChecks(l, flags, photos.length, verified, avg?.v ?? null),
      blockedReason:
        l.status !== 'in_review' ? 'This listing isn’t waiting for review' : verified ? null : 'Can’t publish until the host’s identity is verified',
    };
  }

  async publish(admin: AuthUser, id: string, now = new Date()): Promise<AdminListingDetailDto> {
    assertCan(this.abilities.for(admin), 'moderate', 'Listing');
    const published = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ l: listings, kycStatus: users.kycStatus })
        .from(listings)
        .innerJoin(users, eq(users.id, listings.hostId))
        .where(and(eq(listings.id, id), isNull(listings.deletedAt)))
        .for('update', { of: listings })
        .limit(1);
      if (!row) throw notFound('Listing');
      if (row.l.status !== 'in_review') throw conflict('This listing isn’t waiting for review', ERROR_CODES.invalidTransition);
      if (row.kycStatus !== 'verified') throw conflict('Can’t publish until the host’s identity is verified');
      const [updated] = await tx
        .update(listings)
        .set({
          status: 'published',
          publishedAt: row.l.publishedAt ?? now,
          reviewNote: null,
          reviewSnapshot: { title: row.l.title, description: row.l.description, reviewedAt: now.toISOString() },
          updatedAt: now,
        })
        .where(eq(listings.id, id))
        .returning();
      await recordAudit(tx, admin.id, { action: 'listing.publish', targetType: 'listing', targetId: id, targetLabel: row.l.title, before: { status: 'in_review' }, after: { status: 'published' } });
      return updated!;
    });
    await this.listingsService.sendPublishedEmail(published);
    return this.detail(admin, id);
  }

  async requestChanges(admin: AuthUser, id: string, input: RequestChangesInput, now = new Date()): Promise<AdminListingDetailDto> {
    assertCan(this.abilities.for(admin), 'moderate', 'Listing');
    const { row, host } = await this.db.transaction(async (tx) => {
      const [found] = await tx
        .select({ l: listings, host: users })
        .from(listings)
        .innerJoin(users, eq(users.id, listings.hostId))
        .where(and(eq(listings.id, id), isNull(listings.deletedAt)))
        .for('update', { of: listings })
        .limit(1);
      if (!found) throw notFound('Listing');
      if (found.l.status !== 'in_review') throw conflict('This listing isn’t waiting for review', ERROR_CODES.invalidTransition);
      await tx
        .update(listings)
        .set({
          status: 'rejected',
          reviewNote: input.message,
          reviewSnapshot: { title: found.l.title, description: found.l.description, reviewedAt: now.toISOString() },
          updatedAt: now,
        })
        .where(eq(listings.id, id));
      await recordAudit(tx, admin.id, {
        action: 'listing.request_changes',
        targetType: 'listing',
        targetId: id,
        targetLabel: found.l.title,
        before: { status: 'in_review' },
        after: { status: 'rejected' },
        note: input.message,
      });
      return { row: found.l, host: found.host };
    });
    if (host.email && !host.deletedAt) {
      await this.notifications
        .sendEmail({
          template: 'listing-changes-requested',
          to: host.email,
          userId: host.id,
          data: {
            firstName: host.firstName,
            listingTitle: row.title,
            message: input.message,
            editUrl: `${this.env.WEB_ORIGIN.replace(/\/$/, '')}/host/listings/${id}/edit`,
          },
        })
        .catch((err: unknown) => this.logger.warn(`Changes-requested email not queued: ${String(err)}`));
    }
    return this.detail(admin, id);
  }
}
