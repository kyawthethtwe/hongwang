/** Special offers against real Postgres: the host lowers a request's price, the guest accepts it or lets it run out. */
import { ERROR_CODES, OFFER_TTL_MS, PAYMENT_HOLD_TTL_MS } from '@hongwang/shared';
import { eq } from 'drizzle-orm';
import type { AuthUser } from '../src/common/auth';
import { bookingEvents, bookings, receipts } from '../src/database/schema';
import { BookingEmails } from '../src/modules/bookings/booking-emails.service';
import { BookingLifecycleService } from '../src/modules/bookings/booking-lifecycle.service';
import { createBookingTestApp, storedFiles, type BookingTestApp } from './setup/booking-app';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createListing, createUser } from './setup/fixtures';

const describeDb = process.env[SKIP_ENV] ? describe.skip : describe;

const NOW = new Date('2026-12-20T03:00:00Z');
const later = (ms: number) => new Date(NOW.getTime() + ms);
const HOUR = 3_600_000;
const DATES = { checkIn: '2027-02-10', checkOut: '2027-02-13' };

describeDb('Special offers (real Postgres)', () => {
  let app: BookingTestApp;
  let host: AuthUser;
  let guest: AuthUser;

  beforeAll(async () => {
    app = await createBookingTestApp(testDatabaseUrl()!);
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(async () => {
    await truncateAll(app.db);
    jest.clearAllMocks();
    storedFiles.clear();
    host = await createUser(app.db, 'host');
    guest = await createUser(app.db, 'guest');
  });

  /** 3 nights at ฿1,200 + ฿300 cleaning, waiting for the host. */
  async function request() {
    const listing = await createListing(app.db, host.id, { instantBook: false });
    const b = await app.bookings.create(guest, { listingId: listing.id, ...DATES, guests: 1, message: 'Is there a discount?' }, NOW);
    expect(b).toMatchObject({ status: 'requested', offer: null });
    return { b, listing };
  }
  const emails = (template: string) => app.notifications.sendEmail.mock.calls.filter(([job]) => job.template === template).map(([job]) => job.data);

  it('the guest accepts: the dates are held and everything uses the offered price', async () => {
    const { b } = await request();
    const offered = await app.bookings.sendOffer(host, b.id, { nightsTotal: 300_000 }, later(HOUR));
    expect(offered).toMatchObject({
      status: 'requested',
      offer: { nightsTotal: 300_000, serviceFee: 33_000, total: 363_000, hostPayout: 315_000 },
      requestExpiresAt: later(HOUR + OFFER_TTL_MS).toISOString(),
    });
    expect(offered.pricing).toEqual(b.pricing);
    expect(emails('booking-offer-guest')).toEqual([expect.objectContaining({ total: '฿3,630', oldTotal: '฿4,290' })]);
    expect(app.queue.add).toHaveBeenCalledWith('expire-request', { bookingId: b.id }, expect.objectContaining({ jobId: expect.stringMatching(/-\d+$/) }));

    const held = await app.bookings.acceptOffer(guest, b.id, { nightsTotal: 300_000 }, later(2 * HOUR));
    expect(held).toMatchObject({
      status: 'payment_hold',
      offer: null,
      holdExpiresAt: later(2 * HOUR + PAYMENT_HOLD_TTL_MS).toISOString(),
      pricing: { nightsSubtotal: 360_000, offerDiscount: 60_000, nightsTotal: 300_000, cleaningFee: 30_000, serviceFee: 33_000, total: 363_000 },
    });

    await app.payments.simulate(guest, b.id, later(2 * HOUR));
    const [r] = await app.db.select().from(receipts).where(eq(receipts.bookingId, b.id));
    expect(r!.details.total).toBe(363_000);
    expect(r!.details.lines).toContainEqual({ label: 'Special offer', amount: -60_000 });
    expect(r!.details.lines.reduce((n, l) => n + l.amount, 0)).toBe(363_000);
    const events = await app.db.select({ actor: bookingEvents.actor, to: bookingEvents.toStatus }).from(bookingEvents).where(eq(bookingEvents.bookingId, b.id));
    expect(events).toEqual(expect.arrayContaining([{ actor: 'host', to: 'requested' }, { actor: 'guest', to: 'payment_hold' }]));
  });

  it('a changed offer replaces the old one, and the old price can’t be accepted any more', async () => {
    const { b } = await request();
    await app.bookings.sendOffer(host, b.id, { nightsTotal: 300_000 }, NOW);
    await app.bookings.sendOffer(host, b.id, { nightsTotal: 330_000 }, later(HOUR));
    await expect(app.bookings.acceptOffer(guest, b.id, { nightsTotal: 300_000 }, later(HOUR))).rejects.toMatchObject({ status: 409, code: ERROR_CODES.conflict });
    await expect(app.bookings.acceptOffer(guest, b.id, { nightsTotal: 330_000 }, later(HOUR))).resolves.toMatchObject({ pricing: { offerDiscount: 30_000 } });
  });

  it('checks who, how much and what kind of booking', async () => {
    const { b } = await request();
    await expect(app.bookings.sendOffer(guest, b.id, { nightsTotal: 300_000 }, NOW)).rejects.toMatchObject({ status: 403 });
    await expect(app.bookings.sendOffer(host, b.id, { nightsTotal: 360_000 }, NOW)).rejects.toMatchObject({ status: 400 });
    await expect(app.bookings.sendOffer(host, b.id, { nightsTotal: 29_900 }, NOW)).rejects.toMatchObject({ status: 400 });
    await expect(app.bookings.acceptOffer(guest, b.id, { nightsTotal: 300_000 }, NOW)).rejects.toMatchObject({ status: 409 });

    await app.bookings.sendOffer(host, b.id, { nightsTotal: 300_000 }, NOW);
    await expect(app.bookings.acceptOffer(host, b.id, { nightsTotal: 300_000 }, NOW)).rejects.toMatchObject({ status: 403 });
    await expect(app.bookings.approve(host, b.id, NOW)).rejects.toMatchObject({ status: 409 });
    await expect(app.bookings.reject(host, b.id, {}, NOW)).resolves.toMatchObject({ status: 'rejected', offer: null });
    await expect(app.bookings.sendOffer(host, b.id, { nightsTotal: 300_000 }, NOW)).rejects.toMatchObject({ status: 409 });

    const monthly = await createListing(app.db, host.id, { monthlyEnabled: true, monthlyPrice: 1_800_000, monthlyDepositMonths: 1, minMonths: 1, maxMonths: 6 });
    const m = await app.bookings.createMonthly(guest, { listingId: monthly.id, moveIn: '2027-01-15', months: 2, guests: 1, message: 'Hi, I start a job in Ari in January.' }, NOW);
    await expect(app.bookings.sendOffer(host, m.id, { nightsTotal: 300_000 }, NOW)).rejects.toMatchObject({ status: 409 });
  });

  it('doesn’t hold the dates: someone else can take them first', async () => {
    const { b, listing } = await request();
    await app.bookings.sendOffer(host, b.id, { nightsTotal: 300_000 }, NOW);
    const other = await createUser(app.db, 'other');
    const o = await app.bookings.create(other, { listingId: listing.id, ...DATES, guests: 1, message: 'Hello' }, NOW);
    await app.bookings.approve(host, o.id, NOW);
    await expect(app.bookings.acceptOffer(guest, b.id, { nightsTotal: 300_000 }, NOW)).rejects.toMatchObject({ status: 409, code: ERROR_CODES.datesUnavailable });
    const [row] = await app.db.select().from(bookings).where(eq(bookings.id, b.id));
    expect(row).toMatchObject({ status: 'requested', nightsTotal: 360_000, offerDiscount: 0 });
    await expect(app.bookings.sendOffer(host, b.id, { nightsTotal: 280_000 }, NOW)).rejects.toMatchObject({ code: ERROR_CODES.datesUnavailable });
  });

  it('runs out after 24 hours, not at the request’s first deadline', async () => {
    const { b } = await request();
    await app.bookings.sendOffer(host, b.id, { nightsTotal: 300_000 }, later(20 * HOUR));
    const lifecycle = new BookingLifecycleService(app.db, app.moduleRef.get(BookingEmails, { strict: false }), {} as never, {} as never);
    await expect(lifecycle.expireRequest(b.id, later(24 * HOUR + 1000))).resolves.toBe(false);
    await expect(app.bookings.acceptOffer(guest, b.id, { nightsTotal: 300_000 }, later(44 * HOUR + 1000))).rejects.toMatchObject({ message: 'This offer has expired' });
    const [row] = await app.db.select().from(bookings).where(eq(bookings.id, b.id));
    expect(row!.status).toBe('expired');
    await expect(app.bookings.get(guest, b.id)).resolves.toMatchObject({ status: 'expired', offer: { total: 363_000 } });
    expect(emails('booking-expired-guest')).toEqual([expect.objectContaining({ reason: 'offer' })]);
  });
});
