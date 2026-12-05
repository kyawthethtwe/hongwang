/**
 * Double-blind reviews against real Postgres (M2); the emails are mocks.
 *
 *   DATABASE_URL_TEST=postgres://hongwang:hongwang@localhost:5433/hongwang_test pnpm --filter @hongwang/api test:e2e
 */
import { addDays, ERROR_CODES, type SubmitReviewInput } from '@hongwang/shared';
import { eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { AbilityFactory } from '../src/authz/ability';
import type { AuthUser } from '../src/common/auth';
import { createDatabase, type Database } from '../src/database/database.module';
import { bookings, listings } from '../src/database/schema';
import { BookingReadService } from '../src/modules/bookings/booking-read.service';
import type { ReviewEmails } from '../src/modules/reviews/reviews-core';
import { ReviewsProcessor } from '../src/modules/reviews/reviews.processor';
import { ReviewsService } from '../src/modules/reviews/reviews.service';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createListing, createUser } from './setup/fixtures';

const skipReason = process.env[SKIP_ENV];
const describeDb = skipReason ? describe.skip : describe;

// Check-out Dec 1: reviews close at midnight after Dec 15, Bangkok time (17:00 UTC).
const CHECK_OUT = '2026-12-01';
const DURING = new Date('2026-12-05T03:00:00Z');
const AFTER = new Date('2026-12-15T17:00:00Z');

const guestReview: SubmitReviewInput = {
  rating: 4,
  categories: { cleanliness: 5, accuracy: 4, location: 5, communication: 5, value: 4 },
  publicText: 'Bright and quiet. The desk is great.',
  privateNote: 'The shower drain is slow.',
};
const hostReview: SubmitReviewInput = {
  rating: 5,
  categories: { cleanliness: 5, communication: 5, house_rules: 5 },
  publicText: 'A great guest.',
  privateNote: 'Thanks for the flowers!',
};

describeDb('Reviews (real Postgres)', () => {
  let db: Database;
  let pool: Pool;
  let service: ReviewsService;
  let processor: ReviewsProcessor;
  const emails = { published: jest.fn(async () => undefined), reminder: jest.fn(async () => undefined) };
  let host: AuthUser;
  let guest: AuthUser;
  let listingId: string;
  let bookingId: string;

  beforeAll(() => {
    ({ db, pool } = createDatabase(testDatabaseUrl()!, 5));
    service = new ReviewsService(db, new AbilityFactory(), emails as unknown as ReviewEmails);
    processor = new ReviewsProcessor(db, emails as unknown as ReviewEmails);
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    await truncateAll(db);
    jest.clearAllMocks();
    host = await createUser(db, 'host');
    guest = await createUser(db, 'guest');
    listingId = (await createListing(db, host.id)).id;
    bookingId = await addBooking('completed', guest.id);
  });

  async function addBooking(status: 'completed' | 'confirmed', guestId: string, checkOut = CHECK_OUT) {
    const [b] = await db
      .insert(bookings)
      .values({
        ref: `BK-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        listingId,
        guestId,
        hostId: host.id,
        status,
        checkIn: addDays(checkOut, -3),
        checkOut,
        guests: 1,
        nights: 3,
        nightlyPrices: [],
        nightsSubtotal: 360000,
        nightsTotal: 360000,
        cleaningFee: 30000,
        serviceFee: 39000,
        total: 429000,
        hostFee: 10800,
        hostPayout: 379200,
        cancellationPolicy: 'moderate',
        instant: true,
        confirmedAt: new Date('2026-11-20T00:00:00Z'),
        completedAt: status === 'completed' ? new Date('2026-12-02T00:00:00Z') : null,
      })
      .returning({ id: bookings.id });
    return b!.id;
  }

  const listingRating = async () =>
    (await db.select({ avg: listings.ratingAvg, n: listings.reviewCount }).from(listings).where(eq(listings.id, listingId)))[0]!;

  it('opens only after the stay, and only to its guest and host', async () => {
    const upcoming = await addBooking('confirmed', guest.id, '2026-12-20');
    await expect(service.submit(guest, upcoming, guestReview, DURING)).rejects.toMatchObject({ status: 409, code: ERROR_CODES.reviewClosed });
    expect((await service.state(guest, upcoming, DURING)).status).toBe('not_open');

    const outsider = await createUser(db, 'outsider');
    await expect(service.state(outsider, bookingId, DURING)).rejects.toMatchObject({ status: 404 });
    await expect(service.submit(outsider, bookingId, guestReview, DURING)).rejects.toMatchObject({ status: 404 });
    expect(await service.state(guest, bookingId, DURING)).toMatchObject({ role: 'guest', status: 'open', lastDay: '2026-12-15', mine: null });
  });

  it('keeps a submitted review hidden until the other side submits, then publishes both', async () => {
    await service.submit(guest, bookingId, guestReview, DURING);
    const hostView = await service.state(host, bookingId, DURING);
    expect(hostView).toMatchObject({ role: 'host', otherSubmitted: true, theirs: null, status: 'open' });
    expect((await service.listingReviews(undefined, listingId, {})).items).toEqual([]);
    expect(await listingRating()).toEqual({ avg: null, n: 0 });
    expect(emails.published).not.toHaveBeenCalled();

    await service.submit(host, bookingId, hostReview, DURING);
    expect(emails.published).toHaveBeenCalledWith(bookingId);
    const guestView = await service.state(guest, bookingId, DURING);
    expect(guestView.status).toBe('closed');
    expect(guestView.theirs).toMatchObject({ rating: 5, publicText: 'A great guest.', privateNote: 'Thanks for the flowers!' });
    expect((await service.state(host, bookingId, DURING)).theirs).toMatchObject({ rating: 4, privateNote: 'The shower drain is slow.' });

    expect(await listingRating()).toEqual({ avg: 4, n: 1 });
    const page = await service.listingReviews(undefined, listingId, {});
    expect(page.items).toEqual([expect.objectContaining({ rating: 4, text: 'Bright and quiet. The desk is great.', stayedIn: '2026-11', author: expect.objectContaining({ firstName: 'Guest' }) })]);
    expect(page.summary).toMatchObject({ average: 4, count: 1, categories: { cleanliness: 5, accuracy: 4, location: 5, communication: 5, value: 4 } });
    expect(JSON.stringify(page)).not.toContain('shower drain'); // private notes never go public
  });

  it('saves drafts, edits a submitted review through submit, and locks it once published', async () => {
    await service.save(guest, bookingId, { rating: 3, publicText: 'Draft' }, DURING);
    expect((await service.state(guest, bookingId, DURING)).mine).toMatchObject({ rating: 3, publicText: 'Draft', submittedAt: null });

    await expect(service.submit(guest, bookingId, { ...guestReview, categories: { cleanliness: 5 } }, DURING)).rejects.toMatchObject({ status: 400 });

    await service.submit(guest, bookingId, guestReview, DURING);
    await expect(service.save(guest, bookingId, { rating: 1 }, DURING)).rejects.toMatchObject({ status: 409 });
    await service.submit(guest, bookingId, { ...guestReview, rating: 5 }, DURING);
    expect((await service.state(guest, bookingId, DURING)).mine?.rating).toBe(5);

    await service.submit(host, bookingId, hostReview, DURING);
    await expect(service.submit(guest, bookingId, guestReview, DURING)).rejects.toMatchObject({ code: ERROR_CODES.reviewClosed });
  });

  it('publishes what was submitted when the window closes, and nothing more', async () => {
    await service.submit(guest, bookingId, guestReview, DURING);
    await service.save(host, bookingId, { rating: 2 }, DURING); // a draft never goes public

    await expect(service.submit(host, bookingId, hostReview, AFTER)).rejects.toMatchObject({ code: ERROR_CODES.reviewClosed });
    expect(await processor.sweep(new Date(AFTER.getTime() - 1000))).toBe(0);
    expect(await processor.sweep(AFTER)).toBe(1);
    expect(await processor.close(bookingId, AFTER)).toBe(0); // idempotent

    expect((await service.state(host, bookingId, AFTER)).theirs).toMatchObject({ rating: 4 });
    expect((await service.state(guest, bookingId, AFTER)).theirs).toBeNull();
    expect(await listingRating()).toEqual({ avg: 4, n: 1 });
    expect(emails.published).toHaveBeenCalledTimes(1);
  });

  it('two sides submitting at once still publish both, once', async () => {
    await Promise.all([service.submit(guest, bookingId, guestReview, DURING), service.submit(host, bookingId, hostReview, DURING)]);
    expect((await service.state(guest, bookingId, DURING)).theirs).not.toBeNull();
    expect((await service.state(host, bookingId, DURING)).theirs).not.toBeNull();
    expect(emails.published).toHaveBeenCalledTimes(1);
  });

  it('pages listing reviews, and hidden reviews leave the page and the rating', async () => {
    const guests = [guest, await createUser(db, 'second'), await createUser(db, 'third')];
    const ids = [bookingId, await addBooking('completed', guests[1]!.id, '2026-11-25'), await addBooking('completed', guests[2]!.id, '2026-11-22')];
    for (const [n, g] of guests.entries()) {
      await service.submit(g, ids[n]!, { ...guestReview, rating: n + 3 }, DURING);
      await service.submit(host, ids[n]!, hostReview, new Date(DURING.getTime() + n * 1000));
    }
    expect(await listingRating()).toEqual({ avg: 4, n: 3 });

    const first = await service.listingReviews(undefined, listingId, { limit: 2 });
    const second = await service.listingReviews(undefined, listingId, { limit: 2, cursor: first.nextCursor! });
    expect([...first.items, ...second.items].map((r) => r.rating)).toEqual([5, 4, 3]);
    expect(second.nextCursor).toBeNull();

    const reviewId = first.items[0]!.id;
    await expect(service.hide(host, reviewId, { reason: 'Mean' })).rejects.toMatchObject({ status: 403 });
    await service.hide({ ...host, role: 'admin' }, reviewId, { reason: 'Personal details' });
    expect((await service.listingReviews(undefined, listingId, {})).items.map((r) => r.rating)).toEqual([4, 3]);
    expect(await listingRating()).toEqual({ avg: 3.5, n: 2 });
  });

  it('puts the review status on the booking, and the guest rating for hosts', async () => {
    const read = new BookingReadService(db);
    await service.submit(guest, bookingId, guestReview, DURING);
    const asGuest = await read.findDto(bookingId, guest);
    expect(asGuest!.review).toMatchObject({ lastDay: '2026-12-15', mine: 'submitted', otherSubmitted: false });
    expect(asGuest!.guestRating).toBeNull();

    await service.submit(host, bookingId, hostReview, DURING);
    const asHost = await read.findDto(bookingId, host);
    expect(asHost!.review).toMatchObject({ mine: 'published', open: false });
    expect(asHost!.guestRating).toEqual({ average: 5, count: 1 });
  });
});
