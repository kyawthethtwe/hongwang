/**
 * Monthly stays against real Postgres (M5, batch 1): quote, request, accept with a 24-hour pay
 * window, pay the first month and deposit, the payout, the dates held, cancellation and search.
 *
 *   DATABASE_URL_TEST=postgres://hongwang:hongwang@localhost:5433/hongwang_test pnpm --filter @hongwang/api test:e2e
 */
import { addDays, ERROR_CODES, MONTHLY_PAY_TTL_MS, searchQuerySchema, todayInBangkok, type SearchQuery } from '@hongwang/shared';
import { eq } from 'drizzle-orm';
import type { AuthUser } from '../src/common/auth';
import { listings, payouts } from '../src/database/schema';
import { SearchService } from '../src/modules/search/search.service';
import { createBookingTestApp, type BookingTestApp } from './setup/booking-app';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createListing, createUser } from './setup/fixtures';

const skipReason = process.env[SKIP_ENV];
const describeDb = skipReason ? describe.skip : describe;

// 10:00 Bangkok, Mon Mar 1 2027. ฿18,000 a month, 2 months' deposit, 3 months minimum.
const NOW = new Date('2027-03-01T03:00:00Z');
const MONTHLY = {
  monthlyEnabled: true,
  monthlyPrice: 1_800_000,
  monthlyDepositMonths: 2 as const,
  minMonths: 3,
  maxMonths: 12,
  electricityRate: 700,
  waterRate: 2000,
};

describeDb('Monthly stays (real Postgres)', () => {
  let app: BookingTestApp;
  let host: AuthUser;
  let guest: AuthUser;
  let other: AuthUser;
  let listingId: string;
  const request = { listingId: '', moveIn: '2027-04-15', months: 3, guests: 1, message: 'Hi, I start a job in Ari in April.' };

  beforeAll(async () => {
    app = await createBookingTestApp(testDatabaseUrl()!);
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await truncateAll(app.db);
    jest.clearAllMocks();
    host = await createUser(app.db, 'host');
    guest = await createUser(app.db, 'guest');
    other = await createUser(app.db, 'other');
    listingId = (await createListing(app.db, host.id, MONTHLY)).id;
    request.listingId = listingId;
  });

  async function paidMonthly() {
    const b = await app.bookings.createMonthly(guest, request, NOW);
    await app.bookings.approve(host, b.id, NOW);
    return app.payments.simulate(guest, b.id, NOW);
  }

  it('quotes the first month and deposit, and says why a stay doesn’t fit', async () => {
    const q = await app.bookings.monthlyQuote(guest, request, NOW);
    expect(q).toMatchObject({ available: true, reasons: [], freeCancellationUntil: '2027-03-16' });
    expect(q.quote).toMatchObject({ moveOut: '2027-07-15', rent: 1_800_000, deposit: 3_600_000, firstPayment: 5_400_000, hostPayout: 1_710_000 });

    expect((await app.bookings.monthlyQuote(guest, { ...request, months: 2 }, NOW)).reasons).toEqual(['min_months']);
    expect((await app.bookings.monthlyQuote(host, request, NOW)).reasons).toEqual(['own_listing']);
    const nightlyOnly = await createListing(app.db, host.id);
    expect((await app.bookings.monthlyQuote(guest, { ...request, listingId: nightlyOnly.id }, NOW)).reasons).toEqual(['monthly_off']);
  });

  it('requests, gives 24 hours to pay once accepted, and schedules the month’s payout', async () => {
    const b = await app.bookings.createMonthly(guest, request, NOW);
    expect(b).toMatchObject({
      status: 'requested',
      stayType: 'monthly',
      checkIn: '2027-04-15',
      checkOut: '2027-07-15',
      instant: false,
      monthly: { months: 3, rent: 1_800_000, deposit: 3_600_000, depositMonths: 2, electricityRate: 700, waterRate: 2000 },
      pricing: { total: 5_400_000, serviceFee: 0, cleaningFee: 0, hostFee: 90_000, hostPayout: 1_710_000 },
    });

    const held = await app.bookings.approve(host, b.id, NOW);
    expect(held.status).toBe('payment_hold');
    expect(Date.parse(held.holdExpiresAt!)).toBe(NOW.getTime() + MONTHLY_PAY_TTL_MS);

    const paid = await app.payments.simulate(guest, b.id, NOW);
    expect(paid.status).toBe('confirmed');
    const [payout] = await app.db.select().from(payouts).where(eq(payouts.bookingId, b.id));
    expect(payout).toMatchObject({ status: 'scheduled', amount: 1_710_000 });
  });

  it('locks the terms: a later price change doesn’t touch the booking', async () => {
    const b = await app.bookings.createMonthly(guest, request, NOW);
    await app.db.update(listings).set({ monthlyPrice: 2_500_000 }).where(eq(listings.id, listingId));
    expect((await app.bookings.get(guest, b.id)).monthly?.rent).toBe(1_800_000);
  });

  it('holds the whole stay against nightly bookings once paid', async () => {
    await paidMonthly();
    await expect(
      app.bookings.create(other, { listingId, checkIn: '2027-05-10', checkOut: '2027-05-13', guests: 1 }, NOW),
    ).rejects.toMatchObject({ code: ERROR_CODES.datesUnavailable });
    expect((await app.bookings.monthlyQuote(other, { ...request, moveIn: '2027-06-01' }, NOW)).reasons).toContain('unavailable');
  });

  it('refunds by the 30-day rule and can’t be cancelled once the stay starts', async () => {
    const b = await paidMonthly();
    expect(await app.bookings.cancellationQuote(guest, b.id, new Date('2027-03-10T03:00:00Z'))).toMatchObject({ kind: 'full', refundTotal: 5_400_000 });
    expect(await app.bookings.cancellationQuote(guest, b.id, new Date('2027-04-05T03:00:00Z'))).toMatchObject({ kind: 'partial', refundTotal: 3_600_000 });
    await expect(app.bookings.cancellationQuote(guest, b.id, new Date('2027-04-15T03:00:00Z'))).rejects.toMatchObject({ status: 409 });

    const cancelled = await app.bookings.cancel(guest, b.id, { reason: 'Plans changed' }, new Date('2027-04-05T03:00:00Z'));
    expect(cancelled).toMatchObject({ status: 'cancelled', refundAmount: 3_600_000 });
  });

  describe('search', () => {
    const search = () => new SearchService(app.db);
    const find = (q: SearchQuery) => search().search(searchQuerySchema.parse(q));
    const moveIn = addDays(todayInBangkok(), 30);

    it('finds monthly places by length, deposit and move-in, and counts the ones that need longer', async () => {
      await createListing(app.db, host.id, { title: 'Nightly only' });
      await createListing(app.db, host.id, { ...MONTHLY, title: 'Short stays ok', minMonths: 1, monthlyPrice: 1_200_000, monthlyDepositMonths: 1 });

      const all = await find({ stay: 'monthly' });
      expect(all.items.map((i) => i.title).sort()).toEqual(['Short stays ok', 'Sunny studio near BTS Ari']);
      expect(all.items.find((i) => i.title === 'Short stays ok')?.monthly).toMatchObject({ price: 1_200_000, minMonths: 1 });

      const short = await find({ stay: 'monthly', months: 1 });
      expect(short.items.map((i) => i.title)).toEqual(['Short stays ok']);
      expect(short.longerStays).toEqual({ count: 1, minMonths: 3 });

      expect((await find({ stay: 'monthly', maxDeposit: 1 })).items.map((i) => i.title)).toEqual(['Short stays ok']);
      expect((await find({ stay: 'monthly', maxPrice: 1_500_000 })).items.map((i) => i.title)).toEqual(['Short stays ok']);
      expect((await find({ stay: 'monthly', sort: 'price_asc' })).items[0]?.title).toBe('Short stays ok');

      // Nights held in the middle of the stay hide the place for that move-in and length.
      const free = async () => (await find({ stay: 'monthly', moveIn, months: 3 })).items.map((i) => i.title).sort();
      expect(await free()).toEqual(['Short stays ok', 'Sunny studio near BTS Ari']);
      await app.bookings.create(other, { listingId, checkIn: addDays(moveIn, 40), checkOut: addDays(moveIn, 42), guests: 1 });
      expect(await free()).toEqual(['Short stays ok']);
    });
  });
});
