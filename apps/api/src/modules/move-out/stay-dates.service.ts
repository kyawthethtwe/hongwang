import {
  addMonths,
  daysBetween,
  EXTENSION_ANSWER_TTL_MS,
  extensionAskBy,
  extensionOptions,
  formatTHB,
  leaveWindow,
  todayInBangkok,
  type IsoDate,
} from '@hongwang/shared';
import { Injectable, Logger } from '@nestjs/common';
import { and, eq, lte } from 'drizzle-orm';
import { badRequest, conflict, isExclusionViolation, notFound } from '../../common/errors';
import { InjectDb, type Database, type DbOrTx } from '../../database/database.module';
import { bookingEvents, bookings, listings, stayExtensions } from '../../database/schema';
import { expireStaleHolds, firstTakenNight, hasBlockedNight, lockListingDates } from '../bookings/booking-availability';
import { BookingEmails } from '../bookings/booking-emails.service';
import { BookingTimeouts } from '../bookings/booking-timeouts.service';
import type { BookingRow } from '../bookings/booking-transitions';
import { datesUnavailable } from '../bookings/bookings.service';
import { RefundsService } from '../payments/refunds.service';
import { RentPayments, type RentRow } from '../rent/rent-payments.service';
import { MoveOutEmails } from './move-out-emails.service';

export type ExtensionRow = typeof stayExtensions.$inferSelect;

/** A confirmed monthly stay between move-in and move-out whose end can still change. */
export function canChangeEnd(b: BookingRow, today: IsoDate): boolean {
  return b.stayType === 'monthly' && b.status === 'confirmed' && today >= b.checkIn && today < b.checkOut && !b.noticeGivenOn && !b.terminatedOn;
}

/** The end of the last month that's paid. */
export const paidUntilOf = (b: BookingRow, rows: RentRow[]): IsoDate =>
  rows.reduce((d, r) => (r.status === 'paid' && r.periodEnd > d ? r.periodEnd : d), b.checkIn);

/** Owner: Bookings & Payments module. Changing a monthly stay's end date: leaving early, or staying longer. */
@Injectable()
export class StayDates {
  private readonly logger = new Logger(StayDates.name);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly rent: RentPayments,
    private readonly refunds: RefundsService,
    private readonly timeouts: BookingTimeouts,
    private readonly bookingEmails: BookingEmails,
    private readonly emails: MoveOutEmails,
  ) {}

  // ---------------------------------------------------------------- leaving early

  /** Final: check-out moves to `moveOut`, the last month costs the days stayed, later months are void. */
  async giveNotice(guestId: string, bookingId: string, moveOut: IsoDate, now: Date): Promise<void> {
    const today = todayInBangkok(now);
    const done = await this.db.transaction(async (tx) => {
      const b = await this.lock(tx, bookingId);
      if (b.noticeGivenOn) throw conflict('You already gave notice for this stay.');
      if (!canChangeEnd(b, today)) throw conflict('This stay can’t be ended early now.');
      const rows = await this.rent.lockMonths(tx, b.id);
      const w = leaveWindow({ checkOut: b.checkOut, paidUntil: paidUntilOf(b, rows) }, today);
      if (!w) throw conflict('Leaving early needs 30 days’ notice, and your stay ends before that.');
      if (moveOut < w.earliest || moveOut > w.latest) {
        throw badRequest('Choose another move-out day.', [{ path: ['moveOut'], message: `Choose a day from ${w.earliest} to ${w.latest}` }]);
      }
      const cut = await this.rent.cutMonths(tx, rows, moveOut, now);
      await tx
        .update(bookings)
        .set({ checkOut: moveOut, nights: daysBetween(b.checkIn, moveOut), noticeGivenOn: today, updatedAt: now })
        .where(eq(bookings.id, b.id));
      await tx
        .update(stayExtensions)
        .set({ status: 'withdrawn', answeredAt: now, updatedAt: now })
        .where(and(eq(stayExtensions.bookingId, b.id), eq(stayExtensions.status, 'pending')));
      await tx.insert(bookingEvents).values({
        bookingId: b.id,
        fromStatus: 'confirmed',
        toStatus: 'confirmed',
        actor: 'guest',
        actorId: guestId,
        note: `Notice given: leaves ${moveOut} instead of ${b.checkOut}; last month ${formatTHB(cut.last.amount)} for ${cut.days} days`,
      });
      return { oldCheckOut: b.checkOut, ...cut };
    });
    // An open payment page still has the old amount.
    for (const id of done.changed) await this.refunds.cancelPending(bookingId, id);
    await this.timeouts.completeAfter(bookingId, moveOut);
    await this.emails.noticeGiven(bookingId, { oldCheckOut: done.oldCheckOut, last: done.last, days: done.days });
  }

  // ---------------------------------------------------------------- staying longer

  /** The lengths the guest can ask for: up to the listing's longest stay, while the dates are free. */
  async longerOptions(db: DbOrTx, b: BookingRow, now: Date) {
    const [listing] = await db.select({ maxMonths: listings.maxMonths }).from(listings).where(eq(listings.id, b.listingId)).limit(1);
    const options = extensionOptions({ moveIn: b.checkIn, months: b.months ?? 1 }, Number(listing?.maxMonths ?? 0));
    if (!options.length) return [];
    const taken = await firstTakenNight(db, b.listingId, b.checkOut, now);
    return taken ? options.filter((o) => o.until <= taken) : options;
  }

  async ask(bookingId: string, months: number, now: Date): Promise<void> {
    const today = todayInBangkok(now);
    const id = await this.db.transaction(async (tx) => {
      const b = await this.lock(tx, bookingId);
      if (b.noticeGivenOn) throw conflict('You gave notice for this stay, so it can’t be made longer.');
      if (!canChangeEnd(b, today)) throw conflict('This stay can’t be made longer now.');
      if (today > extensionAskBy(b.checkOut)) throw conflict('Ask to stay longer at least 7 days before you move out.');
      const until = addMonths(b.checkIn, (b.months ?? 1) + months);
      if (!(await this.longerOptions(tx, b, now)).some((o) => o.months === months)) {
        throw datesUnavailable('Those extra months aren’t available. Choose a shorter time.');
      }
      const [row] = await tx
        .insert(stayExtensions)
        .values({ bookingId: b.id, months, newCheckOut: until, expiresAt: new Date(now.getTime() + EXTENSION_ANSWER_TTL_MS), createdAt: now })
        .onConflictDoNothing()
        .returning({ id: stayExtensions.id });
      if (!row) throw conflict('You already asked to stay longer. Wait for the answer first.');
      return row.id;
    });
    await this.emails.longerAsked(id);
  }

  /** The host accepts: check-out moves and the months are added at the same rent. The EXCLUDE constraint guards the dates. */
  async accept(hostId: string, bookingId: string, now: Date): Promise<void> {
    let done: { extensionId: string; until: IsoDate; expired: string[] };
    try {
      done = await this.db.transaction(async (tx) => {
        const [found] = await tx.select({ listingId: bookings.listingId }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
        if (!found) throw notFound('Booking');
        await lockListingDates(tx, found.listingId);
        const expired = await expireStaleHolds(tx, found.listingId, now);
        const b = await this.lock(tx, bookingId);
        const x = await this.pending(tx, b.id, now);
        if (!canChangeEnd(b, todayInBangkok(now))) throw conflict('This stay can’t be made longer now.');
        if (await hasBlockedNight(tx, b.listingId, b.checkOut, x.newCheckOut)) {
          throw datesUnavailable('Some of these nights are blocked in your calendar. Unblock them first.');
        }
        await tx
          .update(bookings)
          .set({ checkOut: x.newCheckOut, nights: daysBetween(b.checkIn, x.newCheckOut), months: (b.months ?? 1) + x.months, updatedAt: now })
          .where(eq(bookings.id, b.id));
        await this.rent.addMonths(tx, b, x.months);
        await tx.update(stayExtensions).set({ status: 'accepted', answeredAt: now, updatedAt: now }).where(eq(stayExtensions.id, x.id));
        await tx.insert(bookingEvents).values({
          bookingId: b.id,
          fromStatus: 'confirmed',
          toStatus: 'confirmed',
          actor: 'host',
          actorId: hostId,
          note: `Stay made longer by ${x.months} ${x.months === 1 ? 'month' : 'months'}: ${b.checkOut} to ${x.newCheckOut}`,
        });
        return { extensionId: x.id, until: x.newCheckOut, expired };
      });
    } catch (err) {
      if (isExclusionViolation(err)) throw datesUnavailable('Another guest booked these dates in the meantime.');
      throw err;
    }
    for (const id of done.expired) {
      await this.refunds.cancelPending(id);
      await this.bookingEmails.expired(id, 'hold');
    }
    await this.timeouts.completeAfter(bookingId, done.until);
    await this.emails.longerAnswered(done.extensionId);
  }

  async decline(bookingId: string, now: Date): Promise<void> {
    const id = await this.db.transaction(async (tx) => {
      const x = await this.pending(tx, bookingId, now);
      await tx.update(stayExtensions).set({ status: 'declined', answeredAt: now, updatedAt: now }).where(eq(stayExtensions.id, x.id));
      return x.id;
    });
    await this.emails.longerAnswered(id);
  }

  /** Requests the host didn't answer in 24 hours: nothing changes, and the guest is told. */
  async expireRequests(now: Date): Promise<number> {
    const rows = await this.db
      .update(stayExtensions)
      .set({ status: 'expired', answeredAt: now, updatedAt: now })
      .where(and(eq(stayExtensions.status, 'pending'), lte(stayExtensions.expiresAt, now)))
      .returning({ id: stayExtensions.id });
    for (const { id } of rows) await this.emails.longerAnswered(id);
    if (rows.length) this.logger.log({ expired: rows.length }, 'Requests to stay longer expired');
    return rows.length;
  }

  // ---------------------------------------------------------------- helpers

  private async lock(tx: DbOrTx, bookingId: string): Promise<BookingRow> {
    const [b] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for('update').limit(1);
    if (!b) throw notFound('Booking');
    return b;
  }

  private async pending(tx: DbOrTx, bookingId: string, now: Date): Promise<ExtensionRow> {
    const [x] = await tx
      .select()
      .from(stayExtensions)
      .where(and(eq(stayExtensions.bookingId, bookingId), eq(stayExtensions.status, 'pending')))
      .for('update')
      .limit(1);
    if (!x) throw conflict('There’s no request to answer. It may have been answered already.');
    if (x.expiresAt <= now) throw conflict('This request has expired.');
    return x;
  }
}
