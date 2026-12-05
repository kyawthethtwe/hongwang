import {
  reviewCategoriesFor,
  reviewClosesAt,
  reviewLastDay,
  type BookingReviewDto,
  type BookingStatus,
  type ReviewCategories,
  type ReviewContentDto,
  type ReviewRole,
  type ReviewStateDto,
} from '@hongwang/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { iso } from '../../common/mappers';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database, type DbOrTx } from '../../database/database.module';
import { bookings, listings, reviews, users } from '../../database/schema';
import { formatEmailDay } from '../bookings/booking-format';
import { NotificationsService } from '../notifications/notifications.service';

export type ReviewRow = typeof reviews.$inferSelect;
type BookingFacts = { status: BookingStatus; checkOut: string };

export const roleOf = (b: { guestId: string; hostId: string }, userId: string): ReviewRole | null =>
  b.guestId === userId ? 'guest' : b.hostId === userId ? 'host' : null;

/** Open while the stay is completed, before the window closes, and until this side is published. */
export function isOpen(b: BookingFacts, mine: ReviewRow | undefined, now: Date): boolean {
  return b.status === 'completed' && now < reviewClosesAt(b.checkOut) && !mine?.publishedAt;
}

export function missingCategories(role: ReviewRole, categories: ReviewCategories): string[] {
  return reviewCategoriesFor(role).filter((c) => !categories[c]);
}

function content(r: ReviewRow, withNote: boolean): ReviewContentDto {
  return {
    rating: r.rating,
    categories: r.categories,
    publicText: r.publicText,
    privateNote: withNote ? r.privateNote : '',
    submittedAt: iso(r.submittedAt),
    publishedAt: iso(r.publishedAt),
  };
}

/** The other side's review stays hidden until it's published (and not hidden by an admin). */
export function reviewState(
  b: BookingFacts & { id: string; checkIn: string },
  role: ReviewRole,
  rows: ReviewRow[],
  extra: Pick<ReviewStateDto, 'other' | 'listing'>,
  now: Date,
): ReviewStateDto {
  const mine = rows.find((r) => r.authorRole === role);
  const theirs = rows.find((r) => r.authorRole !== role);
  return {
    bookingId: b.id,
    role,
    ...extra,
    checkIn: b.checkIn,
    checkOut: b.checkOut,
    lastDay: reviewLastDay(b.checkOut),
    status: b.status !== 'completed' ? 'not_open' : isOpen(b, mine, now) ? 'open' : 'closed',
    mine: mine ? content(mine, true) : null,
    otherSubmitted: !!theirs?.submittedAt,
    theirs: theirs?.publishedAt && !theirs.hiddenAt ? content(theirs, true) : null,
  };
}

export function bookingReviewSummary(b: BookingFacts, role: ReviewRole | null, rows: ReviewRow[], now: Date): BookingReviewDto | null {
  if (b.status !== 'completed' || !role) return null;
  const mine = rows.find((r) => r.authorRole === role);
  const theirs = rows.find((r) => r.authorRole !== role);
  return {
    lastDay: reviewLastDay(b.checkOut),
    open: isOpen(b, mine, now),
    mine: !mine ? 'none' : mine.publishedAt ? 'published' : mine.submittedAt ? 'submitted' : 'draft',
    otherSubmitted: !!theirs?.submittedAt,
  };
}

/** Serializes the two sides' submits for a booking, so both see each other's submission. */
export async function lockBooking(tx: DbOrTx, bookingId: string) {
  const [b] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for('no key update').limit(1);
  return b ?? null;
}

/** The listing's rating from its published, visible guest reviews. */
export async function recomputeListingRating(db: DbOrTx, listingId: string): Promise<void> {
  await db.execute(sql`
    UPDATE listings SET rating_avg = s.avg, review_count = s.n
    FROM (
      SELECT round(avg(rating)::numeric, 2) AS avg, count(*)::int AS n FROM reviews
      WHERE listing_id = ${listingId} AND author_role = 'guest' AND published_at IS NOT NULL AND hidden_at IS NULL
    ) s
    WHERE listings.id = ${listingId}`);
}

/** Publishes every submitted, unpublished review of the booking. Idempotent. */
export async function publishSubmitted(tx: DbOrTx, bookingId: string, now: Date): Promise<ReviewRow[]> {
  const published = await tx
    .update(reviews)
    .set({ publishedAt: now, updatedAt: now })
    .where(and(eq(reviews.bookingId, bookingId), isNotNull(reviews.submittedAt), isNull(reviews.publishedAt)))
    .returning();
  if (published.some((r) => r.authorRole === 'guest')) await recomputeListingRating(tx, published[0]!.listingId);
  return published;
}

/** Review emails to the guest and the host. Queued, never inline. */
@Injectable()
export class ReviewEmails {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly notifications: NotificationsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** `only` limits a reminder to sides that haven't submitted. */
  async reminder(bookingId: string, kind: 'opened' | 'closing', only?: ReviewRole[]) {
    const p = await this.parties(bookingId);
    for (const side of p?.sides ?? []) {
      if (!side.email || (only && !only.includes(side.role))) continue;
      await this.notifications.sendEmail(
        {
          template: 'review-reminder',
          to: side.email,
          userId: side.userId,
          data: {
            firstName: side.firstName,
            otherName: side.otherName,
            listingTitle: p!.listingTitle,
            role: side.role,
            kind,
            lastDay: formatEmailDay(reviewLastDay(p!.checkOut)),
            reviewUrl: side.url,
          },
        },
        { jobId: `review-${kind}-${bookingId}-${side.role}` },
      );
    }
  }

  async published(bookingId: string) {
    const p = await this.parties(bookingId);
    for (const side of p?.sides ?? []) {
      if (!side.email) continue;
      await this.notifications.sendEmail(
        {
          template: 'review-published',
          to: side.email,
          userId: side.userId,
          data: { firstName: side.firstName, otherName: side.otherName, listingTitle: p!.listingTitle, reviewUrl: side.url },
        },
        { jobId: `review-published-${bookingId}-${side.role}` },
      );
    }
  }

  private async parties(bookingId: string) {
    const [row] = await this.db
      .select({
        checkOut: bookings.checkOut,
        listingTitle: listings.title,
        guestId: bookings.guestId,
        hostId: bookings.hostId,
      })
      .from(bookings)
      .innerJoin(listings, eq(listings.id, bookings.listingId))
      .where(eq(bookings.id, bookingId))
      .limit(1);
    if (!row) return null;
    const people = await this.db
      .select({ id: users.id, firstName: users.firstName, email: users.email, deletedAt: users.deletedAt })
      .from(users)
      .where(sql`${users.id} IN (${row.guestId}, ${row.hostId})`);
    const guest = people.find((u) => u.id === row.guestId);
    const host = people.find((u) => u.id === row.hostId);
    if (!guest || !host) return null;
    const origin = this.env.WEB_ORIGIN.replace(/\/$/, '');
    const side = (role: ReviewRole, me: typeof guest, other: typeof guest, url: string) => ({
      role,
      userId: me.id,
      email: me.deletedAt ? null : me.email,
      firstName: me.firstName,
      otherName: other.firstName,
      url,
    });
    return {
      checkOut: row.checkOut,
      listingTitle: row.listingTitle,
      sides: [
        side('guest', guest, host, `${origin}/trips/${bookingId}/review`),
        side('host', host, guest, `${origin}/host/reservations/${bookingId}/review`),
      ],
    };
  }
}
