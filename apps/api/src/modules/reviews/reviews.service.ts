import {
  ERROR_CODES,
  GUEST_REVIEW_CATEGORIES,
  reviewCategoriesFor,
  type HideReviewInput,
  type ListingReviewsDto,
  type ListingReviewsQuery,
  type ReviewCategories,
  type ReviewStateDto,
  type SaveReviewInput,
  type SubmitReviewInput,
} from '@hongwang/shared';
import { Injectable } from '@nestjs/common';
import { and, desc, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { AbilityFactory, assertCan, sub } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { decodeTimeCursor, encodeTimeCursor } from '../../common/cursor';
import { AppException, badRequest, conflict, notFound } from '../../common/errors';
import { InjectDb, type Database, type DbOrTx } from '../../database/database.module';
import { recordAudit } from '../admin/audit';
import { bookings, listingPhotos, listings, reviews, users } from '../../database/schema';
import {
  isOpen,
  lockBooking,
  missingCategories,
  publishSubmitted,
  recomputeListingRating,
  ReviewEmails,
  reviewState,
  roleOf,
} from './reviews-core';

const closed = (message = 'Reviews for this stay are closed.') => new AppException(409, ERROR_CODES.reviewClosed, message);

/** Owner: Reviews module. Contract: packages/shared/src/schemas/reviews.ts. */
@Injectable()
export class ReviewsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly abilities: AbilityFactory,
    private readonly emails: ReviewEmails,
  ) {}

  async state(user: AuthUser, bookingId: string, now = new Date(), db: DbOrTx = this.db): Promise<ReviewStateDto> {
    const [b] = await db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
    const role = b ? roleOf(b, user.id) : null;
    if (!b || !role) throw notFound('Booking');
    const rows = await db.select().from(reviews).where(eq(reviews.bookingId, bookingId));
    const otherId = role === 'guest' ? b.hostId : b.guestId;
    const [other] = await db
      .select({ firstName: users.firstName, lastName: users.lastName, avatarUrl: users.avatarUrl })
      .from(users)
      .where(eq(users.id, otherId))
      .limit(1);
    const [listing] = await db.select({ id: listings.id, title: listings.title }).from(listings).where(eq(listings.id, b.listingId)).limit(1);
    const [photo] = await db
      .select({ url: listingPhotos.url })
      .from(listingPhotos)
      .where(eq(listingPhotos.listingId, b.listingId))
      .orderBy(listingPhotos.position)
      .limit(1);
    return reviewState(
      b,
      role,
      rows,
      {
        other: {
          firstName: other?.firstName ?? 'Guest',
          initials: `${other?.firstName[0] ?? ''}${other?.lastName[0] ?? ''}`.toUpperCase(),
          avatarUrl: other?.avatarUrl ?? null,
        },
        listing: { id: listing!.id, title: listing!.title, coverPhotoUrl: photo?.url ?? null },
      },
      now,
    );
  }

  /** Saves a draft. A submitted review changes only through submit. */
  async save(user: AuthUser, bookingId: string, input: SaveReviewInput, now = new Date()): Promise<ReviewStateDto> {
    await this.db.transaction(async (tx) => {
      const { b, role, mine } = await this.openForWriting(tx, user, bookingId, now);
      if (mine?.submittedAt) throw conflict('This review is already submitted. Submit your changes instead.');
      const categories = input.categories ? this.ownCategories(role, input.categories) : undefined;
      await tx
        .insert(reviews)
        .values({
          bookingId,
          listingId: b.listingId,
          authorId: user.id,
          subjectId: role === 'guest' ? b.hostId : b.guestId,
          authorRole: role,
          rating: input.rating ?? null,
          categories: categories ?? {},
          publicText: input.publicText ?? '',
          privateNote: input.privateNote ?? '',
        })
        .onConflictDoUpdate({
          target: [reviews.bookingId, reviews.authorRole],
          set: {
            ...(input.rating !== undefined && { rating: input.rating }),
            ...(categories && { categories }),
            ...(input.publicText !== undefined && { publicText: input.publicText }),
            ...(input.privateNote !== undefined && { privateNote: input.privateNote }),
            updatedAt: now,
          },
        });
    });
    return this.state(user, bookingId, now);
  }

  /** Submits (or resubmits an edit). Publishes both once the other side has submitted too. */
  async submit(user: AuthUser, bookingId: string, input: SubmitReviewInput, now = new Date()): Promise<ReviewStateDto> {
    const published = await this.db.transaction(async (tx) => {
      const { b, role, mine } = await this.openForWriting(tx, user, bookingId, now);
      const categories = this.ownCategories(role, input.categories);
      const missing = missingCategories(role, categories);
      if (missing.length) {
        throw badRequest('Rate every part of the stay', missing.map((c) => ({ path: ['categories', c], message: 'Pick 1 to 5 stars' })));
      }
      const values = { rating: input.rating, categories, publicText: input.publicText, privateNote: input.privateNote ?? '', updatedAt: now };
      await tx
        .insert(reviews)
        .values({
          bookingId,
          listingId: b.listingId,
          authorId: user.id,
          subjectId: role === 'guest' ? b.hostId : b.guestId,
          authorRole: role,
          submittedAt: now,
          ...values,
        })
        .onConflictDoUpdate({ target: [reviews.bookingId, reviews.authorRole], set: { ...values, submittedAt: mine?.submittedAt ?? now } });
      const [theirs] = await tx
        .select({ submittedAt: reviews.submittedAt })
        .from(reviews)
        .where(and(eq(reviews.bookingId, bookingId), eq(reviews.authorRole, role === 'guest' ? 'host' : 'guest')));
      return theirs?.submittedAt ? publishSubmitted(tx, bookingId, now) : [];
    });
    if (published.length) await this.emails.published(bookingId);
    return this.state(user, bookingId, now);
  }

  async listingReviews(user: AuthUser | undefined, listingId: string, q: ListingReviewsQuery): Promise<ListingReviewsDto> {
    const [listing] = await this.db
      .select({ hostId: listings.hostId, status: listings.status, ratingAvg: listings.ratingAvg, reviewCount: listings.reviewCount })
      .from(listings)
      .where(and(eq(listings.id, listingId), isNull(listings.deletedAt)))
      .limit(1);
    if (!listing || !this.abilities.for(user).can('read', sub('Listing', listing))) throw notFound('Listing');

    const limit = Number(q.limit ?? 6);
    const cursor = decodeTimeCursor(q.cursor);
    const visible = and(eq(reviews.listingId, listingId), eq(reviews.authorRole, 'guest'), isNotNull(reviews.publishedAt), isNull(reviews.hiddenAt));
    const rows = await this.db
      .select({
        id: reviews.id,
        rating: reviews.rating,
        text: reviews.publicText,
        publishedAt: reviews.publishedAt,
        checkIn: bookings.checkIn,
        nights: bookings.nights,
        firstName: users.firstName,
        lastName: users.lastName,
        avatarUrl: users.avatarUrl,
        deletedAt: users.deletedAt,
      })
      .from(reviews)
      .innerJoin(bookings, eq(bookings.id, reviews.bookingId))
      .innerJoin(users, eq(users.id, reviews.authorId))
      .where(
        and(
          visible,
          cursor ? or(lt(reviews.publishedAt, cursor.at), and(eq(reviews.publishedAt, cursor.at), lt(reviews.id, cursor.id))) : undefined,
        ),
      )
      .orderBy(desc(reviews.publishedAt), desc(reviews.id))
      .limit(limit + 1);

    const columns = GUEST_REVIEW_CATEGORIES.map((c) => sql`round(avg((categories ->> ${c})::numeric), 1)::float8 AS ${sql.identifier(c)}`);
    const { rows: averages } = await this.db.execute<Record<string, number | null>>(sql`
      SELECT ${sql.join(columns, sql`, `)} FROM reviews
      WHERE listing_id = ${listingId} AND author_role = 'guest' AND published_at IS NOT NULL AND hidden_at IS NULL`);
    const categories: ReviewCategories = {};
    for (const c of GUEST_REVIEW_CATEGORIES) if (averages[0]?.[c] != null) categories[c] = Number(averages[0][c]);

    const page = rows.slice(0, limit);
    return {
      summary: { average: listing.ratingAvg ?? null, count: listing.reviewCount, categories },
      items: page.map((r) => ({
        id: r.id,
        author: {
          firstName: r.deletedAt ? 'Former guest' : r.firstName,
          initials: r.deletedAt ? '?' : `${r.firstName[0] ?? ''}${r.lastName[0] ?? ''}`.toUpperCase(),
          avatarUrl: r.deletedAt ? null : r.avatarUrl,
        },
        rating: r.rating!,
        text: r.text,
        stayedIn: r.checkIn.slice(0, 7),
        nights: r.nights,
        publishedAt: r.publishedAt!.toISOString(),
      })),
      nextCursor: rows.length > limit ? encodeTimeCursor(page.at(-1)!.publishedAt!, page.at(-1)!.id) : null,
    };
  }

  /** Admin moderation, audit-logged in the same transaction. */
  async hide(user: AuthUser, reviewId: string, input: HideReviewInput, now = new Date()): Promise<void> {
    assertCan(this.abilities.for(user), 'moderate', 'Review');
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(reviews)
        .set({ hiddenAt: now, hiddenById: user.id, hiddenReason: input.reason, updatedAt: now })
        .where(and(eq(reviews.id, reviewId), isNull(reviews.hiddenAt)))
        .returning({ listingId: reviews.listingId, authorRole: reviews.authorRole, text: reviews.publicText });
      if (!row) throw notFound('Review');
      if (row.authorRole === 'guest') await recomputeListingRating(tx, row.listingId);
      await recordAudit(tx, user.id, {
        action: 'review.hide',
        targetType: 'review',
        targetId: reviewId,
        targetLabel: row.text.length > 60 ? `“${row.text.slice(0, 59)}…”` : `“${row.text}”`,
        note: input.reason,
      });
    });
  }

  private async openForWriting(tx: DbOrTx, user: AuthUser, bookingId: string, now: Date) {
    const b = await lockBooking(tx, bookingId);
    const role = b ? roleOf(b, user.id) : null;
    if (!b || !role || !this.abilities.for(user).can('review', sub('Booking', b))) throw notFound('Booking');
    const [mine] = await tx.select().from(reviews).where(and(eq(reviews.bookingId, bookingId), eq(reviews.authorRole, role)));
    if (b.status !== 'completed') throw closed('You can review once the stay is over.');
    if (!isOpen(b, mine, now)) throw closed();
    return { b, role, mine };
  }

  /** Keeps only the categories this side rates. */
  private ownCategories(role: 'guest' | 'host', input: ReviewCategories): ReviewCategories {
    return Object.fromEntries(reviewCategoriesFor(role).filter((c) => input[c] !== undefined).map((c) => [c, input[c]]));
  }
}
