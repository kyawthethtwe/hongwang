import {
  eachNight,
  ERROR_CODES,
  formatTHB,
  freeCancellationUntil,
  MONTHLY_PAY_TTL_MS,
  monthlyFreeCancellationUntil,
  moveOutDate,
  nightsBetween,
  OFFER_TTL_MS,
  offerPriceError,
  PAYMENT_HOLD_TTL_MS,
  QUOTE_REASONS,
  quoteMonthlyStay,
  quoteStay,
  REQUEST_TTL_MS,
  stayFees,
  todayInBangkok,
  type BookingActor,
  type BookingDto,
  type BookingStatus,
  type CancelBookingInput,
  type CreateBookingInput,
  type CreateMonthlyBookingInput,
  type IsoDate,
  type MonthlyQuoteDto,
  type MonthlyQuoteInput,
  type MyBookingsQuery,
  type OfferInput,
  type QuoteDto,
  type QuoteInput,
  type QuoteReason,
  type RefundQuote,
  type RejectBookingInput,
} from '@hongwang/shared';
import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, isNull, lt, or, type SQL } from 'drizzle-orm';
import { AbilityFactory, assertCan, sub } from '../../authz/ability';
import type { AuthUser } from '../../common/auth';
import { AppException, badRequest, conflict, isExclusionViolation, isUniqueViolation, notFound } from '../../common/errors';
import { InjectDb, type Database, type DbOrTx } from '../../database/database.module';
import { bookingEvents, bookings, disputes, listingBlocks, listings } from '../../database/schema';
import { RefundsService } from '../payments/refunds.service';
import { PayoutLedger } from '../payouts/payout-ledger.service';
import {
  expireStaleHolds,
  hasBlockedNight,
  hasHeldOverlap,
  lockListingDates,
  priceOverridesFor,
} from './booking-availability';
import { BookingEmails } from './booking-emails.service';
import { BookingReadService } from './booking-read.service';
import { generateBookingRef, REF_UNIQUE_CONSTRAINT } from './booking-ref';
import { monthlySettingsOf } from '../listings/monthly-terms';
import {
  monthlyRuleViolations,
  monthlyStayStarted,
  QUOTE_REASON_MESSAGES,
  refundFor,
  stayRuleViolations,
  TAB_STATUSES,
  type BookingTab,
} from './booking-rules';
import { BookingTimeouts } from './booking-timeouts.service';
import { applyTransition, assertTransition, invalidTransition, type BookingRow } from './booking-transitions';

/** Longest range we price at all (max_nights catches anything above the listing's own limit). */
const MAX_QUOTED_NIGHTS = 731;
const REF_ATTEMPTS = 5;
const IDEMPOTENCY_KEY_CONSTRAINT = 'bookings_guest_idempotency_key_unique';

export const datesUnavailable = (message = 'Those dates aren’t available any more') =>
  new AppException(409, ERROR_CODES.datesUnavailable, message);

type ListingRow = typeof listings.$inferSelect;
type NewBooking = typeof bookings.$inferInsert;
/** What an Idempotency-Key replay compares. */
type StayKey = { listingId: string; checkIn: IsoDate; checkOut: IsoDate; guests: number };

/** How long a guest has to pay once dates are held: 15 minutes, or 24 hours for a monthly stay. */
export const payWindowMs = (stayType: BookingRow['stayType']) => (stayType === 'monthly' ? MONTHLY_PAY_TTL_MS : PAYMENT_HOLD_TTL_MS);

const offerChanged = () => conflict('This offer changed in the meantime. Check the new price and try again.');

export const monthlyStartedError = () =>
  conflict('This stay has started, so it can’t be cancelled. Leaving early needs 30 days’ notice.');

/** Which side of the booking the caller is on. Only called after a CASL check passed. */
export function actorFor(user: AuthUser, b: Pick<BookingRow, 'guestId' | 'hostId'>): BookingActor {
  if (b.guestId === user.id) return 'guest';
  if (b.hostId === user.id) return 'host';
  return 'admin';
}

/** SQL for a /bookings/mine tab; mirrors `bookingTab` in booking-rules.ts. */
export function tabWhere(tab: BookingTab, today: IsoDate): { where: SQL; orderBy: SQL[] } {
  switch (tab) {
    case 'upcoming':
      return {
        where: and(inArray(bookings.status, [...TAB_STATUSES.upcoming]), gte(bookings.checkOut, today))!,
        orderBy: [asc(bookings.checkIn), asc(bookings.createdAt)],
      };
    case 'past':
      return {
        where: or(eq(bookings.status, 'completed'), and(eq(bookings.status, 'confirmed'), lt(bookings.checkOut, today)))!,
        orderBy: [desc(bookings.checkIn), desc(bookings.createdAt)],
      };
    case 'cancelled':
      return {
        where: inArray(bookings.status, [...TAB_STATUSES.cancelled]),
        orderBy: [desc(bookings.updatedAt)],
      };
  }
}

/**
 * Owner: Bookings & Payments module. Quote, create (request or instant book), approve, reject,
 * cancel. The no-double-booking guarantee is the EXCLUDE constraint on bookings: this service only
 * translates its violation (SQLSTATE 23P01) into 409 DATES_UNAVAILABLE. No application locks.
 */
@Injectable()
export class BookingsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly abilities: AbilityFactory,
    private readonly read: BookingReadService,
    private readonly emails: BookingEmails,
    private readonly timeouts: BookingTimeouts,
    private readonly refunds: RefundsService,
    private readonly payouts: PayoutLedger,
  ) {}

  // ---------------------------------------------------------------- quote

  async quote(user: AuthUser | undefined, input: QuoteInput, now = new Date()): Promise<QuoteDto> {
    const listing = await this.loadListing(input.listingId);
    if (!listing || listing.status !== 'published') throw notFound('Listing');
    this.assertQuotable(input);
    const reasons = stayRuleViolations(listing, input, todayInBangkok(now));
    if (await this.isUnavailable(this.db, listing.id, input.checkIn, input.checkOut, now)) reasons.push('unavailable');
    if (user?.id === listing.hostId) reasons.push('own_listing');
    return {
      available: reasons.length === 0,
      reasons: sortReasons(reasons),
      quote: await this.priceFor(listing, input),
      instantBook: listing.instantBook,
      cancellationPolicy: listing.cancellationPolicy,
      freeCancellationUntil: freeCancellationUntil(listing.cancellationPolicy, input.checkIn),
    };
  }

  async monthlyQuote(user: AuthUser | undefined, input: MonthlyQuoteInput, now = new Date()): Promise<MonthlyQuoteDto> {
    const listing = await this.loadListing(input.listingId);
    if (!listing || listing.status !== 'published') throw notFound('Listing');
    const reasons = monthlyRuleViolations(listing, input, todayInBangkok(now));
    const moveOut = moveOutDate(input.moveIn, input.months);
    if (await this.isUnavailable(this.db, listing.id, input.moveIn, moveOut, now)) reasons.push('unavailable');
    if (user?.id === listing.hostId) reasons.push('own_listing');
    return {
      available: reasons.length === 0,
      reasons: sortReasons(reasons),
      quote: quoteMonthlyStay(monthlySettingsOf(listing), input.moveIn, input.months),
      freeCancellationUntil: monthlyFreeCancellationUntil(input.moveIn),
    };
  }

  // ---------------------------------------------------------------- create

  /**
   * With an Idempotency-Key, a retry gets the booking the first attempt created instead of a 409
   * against the guest's own hold. The key is stored on the booking in the same transaction, so
   * neither a response lost after commit nor a double submit can create a second booking.
   */
  create(user: AuthUser, input: CreateBookingInput, now = new Date(), idempotencyKey: string | null = null): Promise<BookingDto> {
    return this.idempotent(user, input, idempotencyKey, (key) => this.createNew(user, input, now, key));
  }

  /** Request a monthly stay (design E2): always a request, with a message. */
  createMonthly(
    user: AuthUser,
    input: CreateMonthlyBookingInput,
    now = new Date(),
    idempotencyKey: string | null = null,
  ): Promise<BookingDto> {
    const stay = { listingId: input.listingId, checkIn: input.moveIn, checkOut: moveOutDate(input.moveIn, input.months), guests: input.guests };
    return this.idempotent(user, stay, idempotencyKey, (key) => this.createNewMonthly(user, input, stay.checkOut, now, key));
  }

  private async idempotent(
    user: AuthUser,
    stay: StayKey,
    idempotencyKey: string | null,
    createNew: (key: string | null) => Promise<BookingDto>,
  ): Promise<BookingDto> {
    if (!idempotencyKey) return createNew(null);
    const prior = await this.findByIdempotencyKey(user.id, idempotencyKey);
    if (prior) return this.replay(user, prior, stay);
    try {
      return await createNew(idempotencyKey);
    } catch (err) {
      // A concurrent request with the same key got there first (its key row, or its hold on the
      // dates): answer with that booking.
      const lostRace =
        isUniqueViolation(err, IDEMPOTENCY_KEY_CONSTRAINT) ||
        (err instanceof AppException && err.code === ERROR_CODES.datesUnavailable);
      if (!lostRace) throw err;
      const winner = await this.findByIdempotencyKey(user.id, idempotencyKey);
      if (winner) return this.replay(user, winner, stay);
      throw err;
    }
  }

  private async createNew(user: AuthUser, input: CreateBookingInput, now: Date, idempotencyKey: string | null): Promise<BookingDto> {
    const listing = await this.loadListing(input.listingId);
    if (!listing) throw notFound('Listing');
    if (listing.hostId === user.id) {
      throw new AppException(403, ERROR_CODES.ownListing, 'You can’t book your own listing');
    }
    assertCan(this.abilities.for(user), 'book', 'Listing', listing, 'This listing isn’t taking bookings right now');
    this.assertQuotable(input);

    const reasons = sortReasons(stayRuleViolations(listing, input, todayInBangkok(now)));
    if (reasons.length) {
      throw new AppException(400, ERROR_CODES.validation, QUOTE_REASON_MESSAGES[reasons[0]!](listing), { reasons });
    }
    const instant = listing.instantBook;
    const message = input.message?.trim() || null;
    if (!instant && !message) {
      throw badRequest('Add a short message so the host knows who’s coming', [{ path: ['message'], message: 'Add a message for the host' }]);
    }
    if (await this.isUnavailable(this.db, listing.id, input.checkIn, input.checkOut, now)) throw datesUnavailable();

    const price = await this.priceFor(listing, input);
    const status: BookingStatus = instant ? 'payment_hold' : 'requested';
    return this.insertBooking(user, now, {
      ref: '',
      listingId: listing.id,
      guestId: user.id,
      hostId: listing.hostId,
      status,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      guests: input.guests,
      nights: price.nights,
      nightlyPrices: price.nightly,
      nightsSubtotal: price.nightsSubtotal,
      weeklyDiscount: price.weeklyDiscount,
      nightsTotal: price.nightsTotal,
      cleaningFee: price.cleaningFee,
      serviceFee: price.serviceFee,
      total: price.total,
      hostFee: price.hostFee,
      hostPayout: price.hostPayout,
      currency: price.currency,
      cancellationPolicy: listing.cancellationPolicy,
      instant,
      message,
      idempotencyKey,
      holdExpiresAt: instant ? new Date(now.getTime() + PAYMENT_HOLD_TTL_MS) : null,
      requestExpiresAt: instant ? null : new Date(now.getTime() + REQUEST_TTL_MS),
    });
  }

  private async createNewMonthly(
    user: AuthUser,
    input: CreateMonthlyBookingInput,
    moveOut: IsoDate,
    now: Date,
    idempotencyKey: string | null,
  ): Promise<BookingDto> {
    const listing = await this.loadListing(input.listingId);
    if (!listing) throw notFound('Listing');
    if (listing.hostId === user.id) {
      throw new AppException(403, ERROR_CODES.ownListing, 'You can’t book your own listing');
    }
    assertCan(this.abilities.for(user), 'book', 'Listing', listing, 'This listing isn’t taking bookings right now');
    const reasons = sortReasons(monthlyRuleViolations(listing, input, todayInBangkok(now)));
    if (reasons.length) {
      throw new AppException(400, ERROR_CODES.validation, QUOTE_REASON_MESSAGES[reasons[0]!](listing), { reasons });
    }
    if (await this.isUnavailable(this.db, listing.id, input.moveIn, moveOut, now)) throw datesUnavailable();

    const q = quoteMonthlyStay(monthlySettingsOf(listing), input.moveIn, input.months);
    return this.insertBooking(user, now, {
      ref: '',
      listingId: listing.id,
      guestId: user.id,
      hostId: listing.hostId,
      status: 'requested',
      stayType: 'monthly',
      checkIn: input.moveIn,
      checkOut: moveOut,
      guests: input.guests,
      nights: nightsBetween(input.moveIn, moveOut),
      nightlyPrices: [],
      nightsSubtotal: q.rent,
      nightsTotal: q.rent,
      cleaningFee: 0,
      serviceFee: 0,
      total: q.firstPayment,
      hostFee: q.hostFee,
      hostPayout: q.hostPayout,
      currency: q.currency,
      months: q.months,
      monthlyRent: q.rent,
      deposit: q.deposit,
      depositMonths: q.depositMonths,
      electricityRate: q.electricityRate,
      waterRate: q.waterRate,
      cancellationPolicy: listing.cancellationPolicy,
      instant: false,
      message: input.message.trim(),
      idempotencyKey,
      requestExpiresAt: new Date(now.getTime() + REQUEST_TTL_MS),
    });
  }

  /** Inserts the booking (with a fresh ref) under the listing's date lock, then its deadline jobs and emails. */
  private async insertBooking(user: AuthUser, now: Date, values: NewBooking): Promise<BookingDto> {
    const created = await this.withRefRetry(() =>
      this.db.transaction(async (tx) => {
        await lockListingDates(tx, values.listingId);
        // Free nights held by payment holds that ran out, then re-check the host's blocks.
        const expired = await expireStaleHolds(tx, values.listingId, now);
        if (await hasBlockedNight(tx, values.listingId, values.checkIn, values.checkOut)) throw datesUnavailable();
        const [row] = await tx
          .insert(bookings)
          .values({ ...values, ref: generateBookingRef() })
          .returning({ id: bookings.id });
        await tx.insert(bookingEvents).values({
          bookingId: row!.id,
          fromStatus: null,
          toStatus: values.status,
          actor: 'guest',
          actorId: user.id,
          note: values.instant ? 'Instant book' : values.stayType === 'monthly' ? 'Monthly stay request' : 'Request to book',
        });
        return { id: row!.id, expired };
      }),
    );

    await this.afterHoldsExpired(created.expired);
    await this.afterCreate({
      id: created.id,
      status: values.status,
      holdExpiresAt: values.holdExpiresAt ?? null,
      requestExpiresAt: values.requestExpiresAt ?? null,
    });
    return this.dto(created.id, user);
  }

  /** Deadline jobs and request emails for a new booking. Each is deduplicated by job id, so a replay can run it again. */
  private async afterCreate(b: Pick<BookingRow, 'id' | 'status' | 'holdExpiresAt' | 'requestExpiresAt'>) {
    if (b.status === 'payment_hold' && b.holdExpiresAt) {
      await this.timeouts.expireHoldAt(b.id, b.holdExpiresAt);
    } else if (b.status === 'requested' && b.requestExpiresAt) {
      await this.timeouts.expireRequestAt(b.id, b.requestExpiresAt);
      await this.emails.requested(b.id);
    }
  }

  /** A retry of a create that already happened: same stay, so return that booking as it is now. */
  private async replay(user: AuthUser, prior: BookingRow, input: StayKey): Promise<BookingDto> {
    const sameStay =
      prior.listingId === input.listingId &&
      prior.checkIn === input.checkIn &&
      prior.checkOut === input.checkOut &&
      prior.guests === input.guests;
    if (!sameStay) {
      throw new AppException(422, ERROR_CODES.idempotencyKeyReused, 'That Idempotency-Key was already used for a different stay');
    }
    // The first attempt may have failed between commit and its follow-up work.
    await this.afterCreate(prior);
    return this.dto(prior.id, user);
  }

  private async findByIdempotencyKey(guestId: string, key: string): Promise<BookingRow | null> {
    const [row] = await this.db
      .select()
      .from(bookings)
      .where(and(eq(bookings.guestId, guestId), eq(bookings.idempotencyKey, key)))
      .limit(1);
    return row ?? null;
  }

  // ---------------------------------------------------------------- answers: approve, offer, reject

  async approve(user: AuthUser, id: string, now = new Date()): Promise<BookingDto> {
    const b = await this.loadVisible(user, id);
    assertCan(this.abilities.for(user), 'approve', 'Booking', b);
    const actor = actorFor(user, b);
    assertTransition(b.status, 'approve', actor);
    if (b.offerSentAt) throw conflict('You sent a special offer, so it’s the guest’s turn to answer. You can change the offer or decline.');
    await this.assertOpen(b, 'approve', now);
    await this.holdDates(user, b, 'approve', {}, now);
    await this.emails.approved(b.id);
    return this.dto(b.id, user);
  }

  /** Special offer (design C6): a lower price for a nightly request. The guest has 24 hours; the dates aren't held. */
  async sendOffer(user: AuthUser, id: string, input: OfferInput, now = new Date()): Promise<BookingDto> {
    const b = await this.loadVisible(user, id);
    assertCan(this.abilities.for(user), 'offer', 'Booking', b);
    if (b.status !== 'requested') throw conflict('You can only send an offer while the request is waiting for an answer');
    if (b.stayType === 'monthly') throw conflict('Special offers are for nightly stays');
    await this.assertOpen(b, 'approve', now);
    const priceError = offerPriceError(input.nightsTotal, b.nightsTotal, b.nights);
    if (priceError) throw badRequest(priceError, [{ path: ['nightsTotal'], message: priceError }]);
    if (await this.isUnavailable(this.db, b.listingId, b.checkIn, b.checkOut, now)) {
      throw datesUnavailable('These dates aren’t free any more, so you can’t send an offer');
    }
    const requestExpiresAt = new Date(now.getTime() + OFFER_TTL_MS);
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(bookings)
        .set({ offerNightsTotal: input.nightsTotal, offerSentAt: now, requestExpiresAt })
        .where(and(eq(bookings.id, b.id), eq(bookings.status, 'requested')))
        .returning({ id: bookings.id });
      if (!row) throw conflict('This request changed in the meantime. Refresh and try again.');
      const note = `Special offer: ${formatTHB(input.nightsTotal)} for the nights`;
      await tx.insert(bookingEvents).values({ bookingId: b.id, fromStatus: 'requested', toStatus: 'requested', actor: 'host', actorId: user.id, note, createdAt: now });
    });
    await this.timeouts.expireOfferAt(b.id, requestExpiresAt);
    await this.emails.offered(b.id);
    return this.dto(b.id, user);
  }

  /** The offered price becomes the booking's price and the dates are held for payment, in one update. */
  async acceptOffer(user: AuthUser, id: string, input: OfferInput, now = new Date()): Promise<BookingDto> {
    const b = await this.loadVisible(user, id);
    assertCan(this.abilities.for(user), 'accept_offer', 'Booking', b);
    assertTransition(b.status, 'accept_offer', actorFor(user, b));
    if (b.offerNightsTotal === null) throw conflict('There’s no offer on this request');
    await this.assertOpen(b, 'accept_offer', now);
    if (b.offerNightsTotal !== input.nightsTotal) throw offerChanged();
    await this.holdDates(
      user,
      b,
      'accept_offer',
      {
        offerDiscount: b.nightsTotal - input.nightsTotal,
        nightsTotal: input.nightsTotal,
        ...stayFees(input.nightsTotal, b.cleaningFee),
      },
      now,
    );
    return this.dto(b.id, user);
  }

  /** 409 when the request's deadline or check-in has passed; a late request is expired on the spot. */
  private async assertOpen(b: BookingRow, transition: 'approve' | 'accept_offer', now: Date) {
    if (b.requestExpiresAt && b.requestExpiresAt <= now) {
      const expired = await applyTransition(this.db, {
        booking: b,
        transition: 'expire',
        actor: 'system',
        set: { expiredAt: now },
        note: 'No answer in time',
      });
      if (expired) await this.emails.expired(b.id, b.offerSentAt ? 'offer' : 'request');
      throw invalidTransition(b.status, transition, b.offerSentAt ? 'This offer has expired' : 'This request has expired');
    }
    if (b.checkIn < todayInBangkok(now)) {
      throw invalidTransition(b.status, transition, 'The check-in date has already passed');
    }
  }

  /** requested -> payment_hold: the dates are held while the guest pays. */
  private async holdDates(
    user: AuthUser,
    b: BookingRow,
    transition: 'approve' | 'accept_offer',
    set: Partial<NewBooking>,
    now: Date,
  ): Promise<void> {
    const byHost = transition === 'approve';
    const holdExpiresAt = new Date(now.getTime() + payWindowMs(b.stayType));
    let expired: string[];
    try {
      expired = await this.db.transaction(async (tx) => {
        await lockListingDates(tx, b.listingId);
        const stale = await expireStaleHolds(tx, b.listingId, now);
        if (await hasBlockedNight(tx, b.listingId, b.checkIn, b.checkOut)) {
          throw datesUnavailable(byHost ? 'Some of these nights are blocked in your calendar. Unblock them first.' : undefined);
        }
        // requested -> payment_hold makes the row date-holding: the EXCLUDE constraint decides here.
        const row = await applyTransition(tx, {
          booking: b,
          transition,
          actor: actorFor(user, b),
          actorId: user.id,
          set: { ...set, approvedAt: now, holdExpiresAt },
          // The price in `b` is the one being agreed to: an offer sent or changed meanwhile doesn't match.
          where: b.offerNightsTotal === null ? isNull(bookings.offerNightsTotal) : eq(bookings.offerNightsTotal, b.offerNightsTotal),
          note: byHost ? null : 'Accepted a special offer',
        });
        if (!row) throw byHost ? invalidTransition(b.status, transition, 'This request changed in the meantime. Refresh and try again.') : offerChanged();
        return stale;
      });
    } catch (err) {
      if (isExclusionViolation(err)) throw datesUnavailable('Another guest booked these dates in the meantime');
      throw err;
    }

    await this.afterHoldsExpired(expired);
    await this.timeouts.expireHoldAt(b.id, holdExpiresAt);
  }

  async reject(user: AuthUser, id: string, input: RejectBookingInput, now = new Date()): Promise<BookingDto> {
    const b = await this.loadVisible(user, id);
    assertCan(this.abilities.for(user), 'reject', 'Booking', b);
    const actor = actorFor(user, b);
    const row = await applyTransition(this.db, {
      booking: b,
      transition: 'reject',
      actor,
      actorId: user.id,
      set: { rejectedAt: now, rejectReason: input.reason?.trim() || null },
      note: input.reason ?? null,
    });
    if (!row) throw invalidTransition(b.status, 'reject', 'This request changed in the meantime. Refresh and try again.');
    await this.emails.rejected(b.id);
    return this.dto(b.id, user);
  }

  // ---------------------------------------------------------------- cancel

  async cancellationQuote(user: AuthUser, id: string, now = new Date()): Promise<RefundQuote> {
    const b = await this.loadVisible(user, id);
    assertCan(this.abilities.for(user), 'cancel', 'Booking', b);
    const actor = actorFor(user, b);
    assertTransition(b.status, 'cancel', actor);
    const today = todayInBangkok(now);
    if (actor !== 'admin' && monthlyStayStarted(b, today)) throw monthlyStartedError();
    return refundFor(b, actor, today);
  }

  async cancel(user: AuthUser, id: string, input: CancelBookingInput, now = new Date()): Promise<BookingDto> {
    const b = await this.loadVisible(user, id);
    assertCan(this.abilities.for(user), 'cancel', 'Booking', b);
    const actor = actorFor(user, b);
    assertTransition(b.status, 'cancel', actor);
    if (actor !== 'admin' && monthlyStayStarted(b, todayInBangkok(now))) throw monthlyStartedError();
    const charged = b.status === 'confirmed';
    // A dispute settles the stay's money, so a cancellation can't refund it again.
    const [disputed] = await this.db.select({ status: disputes.status }).from(disputes).where(eq(disputes.bookingId, b.id)).orderBy(desc(disputes.createdAt)).limit(1);
    if (disputed?.status === 'open') throw conflict('A problem with this stay is being looked into. Our team will settle any refund.');
    if (disputed) throw conflict('Our team already settled the refund for this stay, so it can’t be cancelled.');
    const quote = refundFor(b, actor, todayInBangkok(now));
    const hostPenalty = actor === 'host' ? quote.hostPenalty : null;

    await this.db.transaction(async (tx) => {
      // Win the status change first (the row is now locked), then move money.
      const row = await applyTransition(tx, {
        booking: b,
        transition: 'cancel',
        actor,
        actorId: user.id,
        set: {
          cancelledAt: now,
          cancelledBy: actor,
          cancelReason: input.reason,
          refundAmount: charged ? quote.refundTotal : 0,
          hostPenalty,
        },
        note: input.reason,
      });
      if (!row) throw invalidTransition(b.status, 'cancel', 'This booking changed in the meantime. Refresh and try again.');
      if (charged) {
        const refunded = await this.refunds.refund(tx, b.id, quote.refundTotal, 'cancel');
        if (refunded !== quote.refundTotal) {
          await tx.update(bookings).set({ refundAmount: refunded }).where(eq(bookings.id, b.id));
        }
        await this.payouts.onCancel(tx, b, quote, hostPenalty, now);
      }
      if (actor === 'host') {
        // Design C6: a host who cancels keeps those nights blocked (no re-selling the dates).
        await tx
          .insert(listingBlocks)
          .values(eachNight(b.checkIn, b.checkOut).map((date) => ({ listingId: b.listingId, date })))
          .onConflictDoNothing();
      }
    });

    if (!charged) await this.refunds.cancelPending(b.id);
    await this.emails.cancelled(b.id);
    return this.dto(b.id, user);
  }

  // ---------------------------------------------------------------- reads

  async mine(user: AuthUser, query: MyBookingsQuery, now = new Date()): Promise<BookingDto[]> {
    const { where, orderBy } = tabWhere(query.tab, todayInBangkok(now));
    return this.read.findDtos(and(eq(bookings.guestId, user.id), where), user, { orderBy, limit: 200 });
  }

  async get(user: AuthUser, id: string): Promise<BookingDto> {
    await this.loadVisible(user, id);
    return this.dto(id, user);
  }

  // ---------------------------------------------------------------- helpers

  private async loadListing(id: string): Promise<ListingRow | null> {
    const [row] = await this.db.select().from(listings).where(eq(listings.id, id)).limit(1);
    return row && !row.deletedAt ? row : null;
  }

  /** The booking, if the caller may read it (CASL); 404 otherwise so ids don't leak. */
  private async loadVisible(user: AuthUser, id: string): Promise<BookingRow> {
    const [row] = await this.db.select().from(bookings).where(eq(bookings.id, id)).limit(1);
    if (!row || !this.abilities.for(user).can('read', sub('Booking', row))) throw notFound('Booking');
    return row;
  }

  private async dto(id: string, user: AuthUser): Promise<BookingDto> {
    const dto = await this.read.findDto(id, user);
    if (!dto) throw notFound('Booking');
    return dto;
  }

  private assertQuotable(input: { checkIn: IsoDate; checkOut: IsoDate }) {
    if (nightsBetween(input.checkIn, input.checkOut) > MAX_QUOTED_NIGHTS) {
      throw badRequest('That stay is too long', [{ path: ['checkOut'], message: 'Choose a shorter stay' }]);
    }
  }

  private async isUnavailable(db: DbOrTx, listingId: string, checkIn: IsoDate, checkOut: IsoDate, now: Date) {
    const [held, blocked] = await Promise.all([
      hasHeldOverlap(db, listingId, checkIn, checkOut, now),
      hasBlockedNight(db, listingId, checkIn, checkOut),
    ]);
    return held || blocked;
  }

  private async priceFor(listing: ListingRow, stay: { checkIn: IsoDate; checkOut: IsoDate }) {
    return quoteStay({
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      basePrice: listing.basePrice,
      cleaningFee: listing.cleaningFee,
      weeklyDiscountPct: listing.weeklyDiscountPct,
      priceOverrides: await priceOverridesFor(this.db, listing.id, stay.checkIn, stay.checkOut),
    });
  }

  /** Retries the create transaction when the random ref collides (bookings_ref_unique). */
  private async withRefRetry<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fn();
      } catch (err) {
        if (isExclusionViolation(err)) throw datesUnavailable('Those dates were just booked by someone else');
        if (attempt < REF_ATTEMPTS && isUniqueViolation(err, REF_UNIQUE_CONSTRAINT)) continue;
        throw err;
      }
    }
  }

  private async afterHoldsExpired(ids: string[]) {
    for (const id of ids) {
      await this.refunds.cancelPending(id);
      await this.emails.expired(id, 'hold');
    }
  }
}

function sortReasons(reasons: QuoteReason[]): QuoteReason[] {
  return [...new Set(reasons)].sort((a, b) => QUOTE_REASONS.indexOf(a) - QUOTE_REASONS.indexOf(b));
}
