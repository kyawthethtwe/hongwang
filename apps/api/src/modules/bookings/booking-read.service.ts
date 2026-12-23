import { freeCancellationUntil, monthlyFreeCancellationUntil, stayFees, type BookingDto, type BookingMonthlyDto, type BookingOfferDto } from '@hongwang/shared';
import { Injectable } from '@nestjs/common';
import { and, eq, inArray, isNotNull, isNull, sql, type BuildQueryResult, type ExtractTablesWithRelations, type SQL } from 'drizzle-orm';
import type { AuthUser } from '../../common/auth';
import { iso, toLatLng, toPublicUser } from '../../common/mappers';
import { InjectDb, type Database, type DbOrTx } from '../../database/database.module';
import * as schema from '../../database/schema';
import { bookings, reviews } from '../../database/schema';
import { reportWindowFor, toBookingDisputeDto } from '../disputes/disputes-core';
import { isStayPayout } from '../payouts/payouts-core';
import { bookingReviewSummary } from '../reviews/reviews-core';

const UNLOCKED_STATUSES = new Set(['confirmed', 'completed']);

type FindOpts = {
  orderBy?: SQL | SQL[];
  limit?: number;
  tx?: DbOrTx;
};

/**
 * Owner: Bookings & Payments module. Shared read model: turns booking rows into BookingDto.
 * The Host module depends on this, so keep `findDtos` / `findDto` signatures stable.
 * Callers do the authorization (CASL) before returning DTOs.
 */
@Injectable()
export class BookingReadService {
  constructor(@InjectDb() private readonly db: Database) {}

  async findDtos(where: SQL | undefined, viewer: AuthUser, opts: FindOpts = {}): Promise<BookingDto[]> {
    const db = opts.tx ?? this.db;
    const rows = await db.query.bookings.findMany({
      where,
      orderBy: opts.orderBy ? (Array.isArray(opts.orderBy) ? opts.orderBy : [opts.orderBy]) : undefined,
      limit: opts.limit,
      with: {
        listing: {
          with: { photos: { orderBy: (p, { asc }) => [asc(p.position)], limit: 1 } },
        },
        guest: true,
        host: true,
        payments: { where: (p, { isNull }) => isNull(p.rentPaymentId), orderBy: (p, { desc }) => [desc(p.createdAt)], limit: 1 },
        reviews: true,
        payouts: { where: (p) => isStayPayout(p), limit: 1 },
        // Deposit disputes are on MoveOutDto.
        disputes: { where: (d, { ne }) => ne(d.source, 'deposit'), orderBy: (d, { desc }) => [desc(d.createdAt)] },
      },
    });
    const ratings = await this.guestRatings(db, rows.filter((r) => r.hostId === viewer.id).map((r) => r.guestId));
    const now = new Date();
    return rows.map((r) => this.toDto(r, viewer, ratings, now));
  }

  /** Published host reviews of these guests, for host viewers; `count` is distinct hosts. */
  private async guestRatings(db: DbOrTx, guestIds: string[]) {
    const out = new Map<string, { average: number; count: number }>();
    if (!guestIds.length) return out;
    const rows = await db
      .select({ id: reviews.subjectId, average: sql<number>`round(avg(${reviews.rating}), 2)::float8`, count: sql<number>`count(distinct ${reviews.authorId})::int` })
      .from(reviews)
      .where(and(inArray(reviews.subjectId, [...new Set(guestIds)]), eq(reviews.authorRole, 'host'), isNotNull(reviews.publishedAt), isNull(reviews.hiddenAt)))
      .groupBy(reviews.subjectId);
    for (const r of rows) out.set(r.id, { average: Number(r.average), count: r.count });
    return out;
  }

  async findDto(id: string, viewer: AuthUser, tx?: DbOrTx): Promise<BookingDto | null> {
    const [dto] = await this.findDtos(eq(bookings.id, id), viewer, { limit: 1, tx });
    return dto ?? null;
  }

  private toDto(r: BookingRowWithRelations, viewer: AuthUser, ratings: Map<string, { average: number; count: number }>, now: Date): BookingDto {
    const viewerRole = viewer.id === r.guestId ? 'guest' : viewer.id === r.hostId ? 'host' : 'admin';
    const l = r.listing;
    const unlocked = UNLOCKED_STATUSES.has(r.status)
      ? {
          address: [l.addressLine, l.subdistrict, l.district, l.province, l.postcode].filter(Boolean).join(', '),
          location: toLatLng(l.location),
          checkInFrom: l.checkInFrom,
          checkOutBy: l.checkOutBy,
        }
      : null;
    const pay = r.payments[0];
    const payout = r.payouts[0];
    return {
      id: r.id,
      ref: r.ref,
      status: r.status,
      stayType: r.stayType,
      monthly: monthlyOf(r),
      viewerRole,
      listing: {
        id: l.id,
        title: l.title,
        coverPhotoUrl: l.photos[0]?.url ?? null,
        area: l.area,
        roomType: l.roomType,
        rating: l.ratingAvg ?? null,
        reviewCount: l.reviewCount,
      },
      guest: toPublicUser(r.guest),
      host: toPublicUser(r.host),
      checkIn: r.checkIn,
      checkOut: r.checkOut,
      nights: r.nights,
      guests: r.guests,
      pricing: {
        nightly: r.nightlyPrices,
        nightsSubtotal: r.nightsSubtotal,
        weeklyDiscount: r.weeklyDiscount,
        offerDiscount: r.offerDiscount,
        nightsTotal: r.nightsTotal,
        cleaningFee: r.cleaningFee,
        serviceFee: r.serviceFee,
        total: r.total,
        hostFee: r.hostFee,
        hostPayout: r.hostPayout,
        currency: 'THB',
      },
      offer: unacceptedOffer(r),
      cancellationPolicy: r.cancellationPolicy,
      freeCancellationUntil:
        r.stayType === 'monthly' ? monthlyFreeCancellationUntil(r.checkIn) : freeCancellationUntil(r.cancellationPolicy, r.checkIn),
      instant: r.instant,
      message: r.message,
      holdExpiresAt: iso(r.holdExpiresAt),
      requestExpiresAt: iso(r.requestExpiresAt),
      confirmedAt: iso(r.confirmedAt),
      cancelledAt: iso(r.cancelledAt),
      cancelledBy: r.cancelledBy,
      cancelReason: viewerRole === 'admin' || r.cancelledBy === viewerRole ? r.cancelReason : null,
      refundAmount: r.refundAmount,
      hostPenalty: viewerRole === 'guest' ? null : r.hostPenalty,
      createdAt: r.createdAt.toISOString(),
      unlocked,
      payment: pay
        ? { status: pay.status, method: pay.method, last4: pay.last4, paidAt: iso(pay.paidAt) }
        : null,
      review: bookingReviewSummary(r, viewerRole === 'admin' ? null : viewerRole, r.reviews, now),
      guestRating: viewerRole === 'host' ? (ratings.get(r.guestId) ?? null) : null,
      payout:
        viewerRole !== 'guest' && payout
          ? { status: payout.status, amount: payout.amount, net: payout.amount - payout.deducted, releaseAt: payout.releaseAt.toISOString(), paidAt: iso(payout.paidAt) }
          : null,
      dispute: r.disputes[0] ? toBookingDisputeDto(r.disputes[0]) : null,
      reportWindow:
        viewerRole === 'guest'
          ? reportWindowFor(
              { status: r.status, checkIn: r.checkIn, checkInFrom: l.checkInFrom, paid: !!r.confirmedAt, payoutStatus: payout?.status ?? null, hasDispute: r.disputes.length > 0 },
              now,
            )
          : null,
    };
  }
}

/** An offer that wasn't accepted: still open, or it ran out with the request. */
function unacceptedOffer(r: typeof bookings.$inferSelect): BookingOfferDto | null {
  if ((r.status !== 'requested' && r.status !== 'expired') || r.offerDiscount > 0 || r.offerNightsTotal === null || !r.offerSentAt) return null;
  return { nightsTotal: r.offerNightsTotal, ...stayFees(r.offerNightsTotal, r.cleaningFee), sentAt: r.offerSentAt.toISOString() };
}

/** The locked terms of a monthly booking (the DB check guarantees them when stay_type is monthly). */
function monthlyOf(r: typeof bookings.$inferSelect): BookingMonthlyDto | null {
  if (r.stayType !== 'monthly') return null;
  return {
    months: r.months ?? 1,
    rent: r.monthlyRent ?? r.nightsTotal,
    deposit: r.deposit,
    depositMonths: r.depositMonths ?? 0,
    electricityRate: r.electricityRate ?? 0,
    waterRate: r.waterRate ?? 0,
  };
}

type Schema = ExtractTablesWithRelations<typeof schema>;
type BookingRowWithRelations = BuildQueryResult<
  Schema,
  Schema['bookings'],
  { with: { listing: { with: { photos: true } }; guest: true; host: true; payments: true; reviews: true; payouts: true; disputes: true } }
>;
