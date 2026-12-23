/** Receipts against real Postgres: one per payment, frozen at payment time, updated by refunds. */
import { and, asc, eq } from 'drizzle-orm';
import type { AuthUser } from '../src/common/auth';
import { listings, payments, receipts, rentPayments, users } from '../src/database/schema';
import { createBookingTestApp, storedFiles, type BookingTestApp } from './setup/booking-app';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createListing, createUser } from './setup/fixtures';

const skipReason = process.env[SKIP_ENV];
const describeDb = skipReason ? describe.skip : describe;

const NOW = new Date('2026-12-20T03:00:00Z');
/** 10:00 Bangkok on a date. */
const at = (day: string) => new Date(`${day}T10:00:00+07:00`);
const MONTHLY = { monthlyEnabled: true, monthlyPrice: 1_800_000, monthlyDepositMonths: 2 as const, minMonths: 3, maxMonths: 6, electricityRate: 700, waterRate: 2000 };

describeDb('Receipts (real Postgres)', () => {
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

  async function nightlyStay() {
    const listing = await createListing(app.db, host.id, { instantBook: true });
    const b = await app.bookings.create(guest, { listingId: listing.id, checkIn: '2027-02-10', checkOut: '2027-02-13', guests: 1 }, NOW);
    return { b, listing };
  }

  async function paidNightly() {
    const { b, listing } = await nightlyStay();
    await app.payments.simulate(guest, b.id, NOW);
    return { b, listing };
  }

  async function paidMonthly() {
    const listing = await createListing(app.db, host.id, MONTHLY);
    const b = await app.bookings.createMonthly(guest, { listingId: listing.id, moveIn: '2027-01-15', months: 3, guests: 1, message: 'Hi, I start a job in Ari in January.' }, NOW);
    await app.bookings.approve(host, b.id, NOW);
    await app.payments.createIntent(guest, { bookingId: b.id, method: 'card' }, NOW);
    await app.payments.simulate(guest, b.id, NOW);
    return b;
  }

  const rows = (bookingId: string) => app.db.select().from(receipts).where(eq(receipts.bookingId, bookingId)).orderBy(asc(receipts.seq));
  const receiptOf = (template: string) => app.notifications.sendEmail.mock.calls.filter(([job]) => job.template === template).map(([job]) => job.receipt);

  it('makes the receipt with the payment, and the guest or an admin can download it', async () => {
    const { b, listing } = await nightlyStay();
    await expect(app.receipts.link(guest, b.id, 1)).rejects.toMatchObject({ status: 404 });
    await app.payments.simulate(guest, b.id, NOW);

    const [r] = await rows(b.id);
    expect(r).toMatchObject({ seq: 1, details: { total: b.pricing.total, listingTitle: listing.title, test: true } });
    expect(r!.details.lines.reduce((n, l) => n + l.amount, 0)).toBe(b.pricing.total);
    expect(receiptOf('booking-confirmed-guest')).toEqual([{ bookingId: b.id, seq: 1 }]);
    expect(receiptOf('booking-confirmed-host')).toEqual([undefined]);

    const link = await app.receipts.link(guest, b.id, 1);
    expect(link).toEqual({ number: `${b.ref}-1`, url: expect.stringMatching(/^http:\/\/files\.test\/receipts\/.+\/paid\.pdf$/) });
    expect([...storedFiles.values()][0]!.subarray(0, 5).toString()).toBe('%PDF-');

    const admin: AuthUser = { ...(await createUser(app.db, 'admin')), role: 'admin' };
    await expect(app.receipts.link(admin, b.id, 1)).resolves.toMatchObject({ number: `${b.ref}-1` });
    await expect(app.receipts.link(host, b.id, 1)).rejects.toMatchObject({ status: 403 });
    await expect(app.receipts.link(await createUser(app.db, 'other'), b.id, 1)).rejects.toMatchObject({ status: 404 });
    await expect(app.receipts.link(guest, b.id, 2)).rejects.toMatchObject({ status: 404 });
  });

  it('keeps what it said at payment time', async () => {
    const { b, listing } = await paidNightly();
    await app.db.update(listings).set({ title: 'Renamed later' }).where(eq(listings.id, listing.id));
    await app.db.update(users).set({ firstName: 'Someone' }).where(eq(users.id, guest.id));
    await app.receipts.link(guest, b.id, 1);
    expect((await rows(b.id)).map((r) => r.details.listingTitle)).toEqual([listing.title]);
  });

  it('a refund updates the same receipt, and its email carries the new one', async () => {
    const { b } = await paidNightly();
    const before = await app.receipts.link(guest, b.id, 1);
    await app.bookings.cancel(guest, b.id, { reason: 'My plans changed' }, NOW);

    const [pay] = await app.db.select().from(payments).where(eq(payments.bookingId, b.id));
    expect(pay!.refundedAmount).toBeGreaterThan(0);
    expect(pay!.refundedAt).toBeInstanceOf(Date);
    expect(receiptOf('booking-cancelled-guest')).toEqual([{ bookingId: b.id, seq: 1 }]);

    const after = await app.receipts.link(guest, b.id, 1);
    expect(after.number).toBe(before.number);
    expect(after.url).not.toBe(before.url);
    expect(await rows(b.id)).toHaveLength(1);
    expect(storedFiles.size).toBe(2);
  });

  it('gives each paid month its own receipt, and the first one shows the deposit coming back', async () => {
    const b = await paidMonthly();
    await app.tick(at('2027-02-15'));
    await app.tick(at('2027-03-15'));
    expect((await rows(b.id)).map((r) => [r.seq, r.details.lines.map((l) => l.amount)])).toEqual([
      [1, [1_800_000, 3_600_000]],
      [2, [1_800_000]],
      [3, [1_800_000]],
    ]);
    expect(receiptOf('rent-paid')).toEqual([
      { bookingId: b.id, seq: 2 },
      { bookingId: b.id, seq: 3 },
    ]);
    expect((await app.receipts.link(guest, b.id, 3)).number).toBe(`${b.ref}-3`);

    // Nobody sent damage items, so the deposit goes back from the checkout payment.
    await app.tick(at('2027-04-15'));
    await app.tick(at('2027-04-19'));
    expect(receiptOf('deposit-settled')).toEqual([{ bookingId: b.id, seq: 1 }, undefined]);
    expect((await app.receipts.link(guest, b.id, 1)).url).toContain('/3600000-');
    expect((await app.receipts.link(guest, b.id, 2)).url).toContain('/paid.pdf');
  });

  it('a month paid twice keeps its first receipt, and the second payment still goes through', async () => {
    const b = await paidMonthly();
    await app.tick(at('2027-02-15'));
    const month2 = (await app.db.select().from(rentPayments).where(and(eq(rentPayments.bookingId, b.id), eq(rentPayments.seq, 2))))[0]!;
    const again = { provider: 'simulated', amount: 1_800_000, method: 'promptpay', last4: null, autopaid: false } as const;
    await expect(app.rentPayments.confirm(month2.id, again)).resolves.toBe('refunded');
    expect((await rows(b.id)).map((r) => [r.seq, r.details.paidWith])).toEqual([
      [1, 'Card •••• 4242'],
      [2, 'Card •••• 4242'],
    ]);
    expect((await app.receipts.link(guest, b.id, 2)).url).toContain('/paid.pdf');
  });

  it('makes one on first download for a payment from before receipts, with the right number', async () => {
    const b = await paidMonthly();
    await app.tick(at('2027-02-15'));
    await app.db.delete(receipts);
    expect((await app.receipts.link(guest, b.id, 2)).number).toBe(`${b.ref}-2`);
    const [first, again] = await Promise.all([app.receipts.link(guest, b.id, 1), app.receipts.link(guest, b.id, 1)]);
    expect(first).toEqual(again);
    expect(first.number).toBe(`${b.ref}-1`);
    expect(await rows(b.id)).toHaveLength(2);
  });
});
