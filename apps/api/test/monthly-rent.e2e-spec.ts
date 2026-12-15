/**
 * Monthly rent against real Postgres (M5, batch 2): notice, autopay, the pay link, the demand, the
 * day-5 reminder and ending the stay on day 7. The clock moves by passing `now` to the sweep.
 *
 *   DATABASE_URL_TEST=postgres://hongwang:hongwang@localhost:5433/hongwang_test pnpm --filter @hongwang/api test:e2e
 */
import { ERROR_CODES } from '@hongwang/shared';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import type { AuthUser } from '../src/common/auth';
import { bookings, payouts, rentPayments } from '../src/database/schema';
import { StripeService } from '../src/modules/payments/stripe.service';
import { createBookingTestApp, type BookingTestApp } from './setup/booking-app';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createListing, createUser } from './setup/fixtures';

const skipReason = process.env[SKIP_ENV];
const describeDb = skipReason ? describe.skip : describe;

const NOW = new Date('2027-03-01T03:00:00Z');
/** 10:00 Bangkok on a 2027 date. */
const at = (day: string) => new Date(`${day}T10:00:00+07:00`);
const MONTHLY = {
  monthlyEnabled: true,
  monthlyPrice: 1_800_000,
  monthlyDepositMonths: 2 as const,
  minMonths: 3,
  maxMonths: 12,
  electricityRate: 700,
  waterRate: 2000,
};

describeDb('Monthly rent (real Postgres)', () => {
  let app: BookingTestApp;
  let host: AuthUser;
  let guest: AuthUser;
  let listingId: string;
  // Apr 15 – Jul 15: month 2 is May 15 – Jun 15 (31 days), notice May 8.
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
    listingId = (await createListing(app.db, host.id, MONTHLY)).id;
    request.listingId = listingId;
  });

  async function paidMonthly(method: 'card' | 'promptpay' = 'card') {
    const b = await app.bookings.createMonthly(guest, request, NOW);
    await app.bookings.approve(host, b.id, NOW);
    await app.payments.createIntent(guest, { bookingId: b.id, method }, NOW);
    return app.payments.simulate(guest, b.id, NOW);
  }

  const months = (bookingId: string) => app.db.select().from(rentPayments).where(eq(rentPayments.bookingId, bookingId)).orderBy(asc(rentPayments.seq));
  const month = async (bookingId: string, seq: number) => (await months(bookingId)).find((m) => m.seq === seq)!;
  const sent = (template: string) => app.notifications.sendEmail.mock.calls.filter(([job]) => job.template === template).map(([job]) => job);

  it('creates the months at checkout and saves the card for autopay', async () => {
    const b = await paidMonthly();
    expect((await months(b.id)).map((m) => [m.seq, m.periodStart, m.dueOn, m.status])).toEqual([
      [1, '2027-04-15', '2027-04-15', 'paid'],
      [2, '2027-05-15', '2027-05-15', 'due'],
      [3, '2027-06-15', '2027-06-15', 'due'],
    ]);
    const s = await app.rent.schedule(guest, b.id);
    expect(s).toMatchObject({ autopay: true, card: { brand: 'visa', last4: '4242' }, payableSeq: 2, deposit: { held: 3_600_000, used: 0 }, terminatedOn: null });
    expect(s.months[1]).toMatchObject({ noticeOn: '2027-05-08', payBy: '2027-05-21', endsOn: '2027-05-22', payout: null });
  });

  it('sends the notice 7 days before and charges the saved card on the due day', async () => {
    const b = await paidMonthly();
    await app.rentPayments.sweep(at('2027-05-07'));
    expect(sent('rent-notice')).toHaveLength(0);

    await app.rentPayments.sweep(at('2027-05-08'));
    expect(sent('rent-notice')).toEqual([expect.objectContaining({ data: expect.objectContaining({ period: 'May 15 – Jun 15', card: 'Visa ending 4242' }) })]);

    await app.rentPayments.sweep(at('2027-05-15'));
    expect(await month(b.id, 2)).toMatchObject({ status: 'paid', autopaid: true, method: 'card', last4: '4242' });
    const [payout] = await app.db.select().from(payouts).where(and(eq(payouts.bookingId, b.id), isNotNull(payouts.rentPaymentId)));
    expect(payout).toMatchObject({ amount: 1_710_000, status: 'scheduled', releaseAt: at('2027-05-15') });
    expect(sent('rent-paid')).toHaveLength(1);

    const hostView = await app.rent.schedule(host, b.id);
    expect(hostView.months.map((m) => m.payout?.amount ?? null)).toEqual([1_710_000, 1_710_000, null]);
    expect(hostView.payableSeq).toBe(3);
  });

  it('pays a month from the link, only the next one, and not twice', async () => {
    const b = await paidMonthly('promptpay');
    expect((await app.rent.schedule(guest, b.id)).card).toBeNull();
    await expect(app.rent.createIntent(guest, b.id, 3, 'card')).rejects.toMatchObject({ code: ERROR_CODES.rentNotPayable });

    await app.rent.createIntent(guest, b.id, 2, 'promptpay');
    const after = await app.rent.simulate(guest, b.id, 2);
    expect(after.months[1]).toMatchObject({ status: 'paid', method: 'promptpay', autopaid: false });
    expect(after.payableSeq).toBe(3);
    await expect(app.rent.createIntent(guest, b.id, 2, 'card')).rejects.toMatchObject({ code: ERROR_CODES.rentNotPayable });
    await expect(app.rent.createIntent(host, b.id, 3, 'card')).rejects.toMatchObject({ status: 403 });

    // Nothing more happens to a paid month.
    await app.rentPayments.sweep(at('2027-05-22'));
    expect(await month(b.id, 2)).toMatchObject({ status: 'paid', demandSentAt: null });
  });

  it('a card paid from the link turns on autopay for the next month', async () => {
    const b = await paidMonthly('promptpay');
    await app.rent.createIntent(guest, b.id, 2, 'card');
    expect(await app.rent.simulate(guest, b.id, 2)).toMatchObject({ card: { last4: '4242' }, autopay: true });
    await app.rentPayments.sweep(at('2027-06-15'));
    expect(await month(b.id, 3)).toMatchObject({ status: 'paid', autopaid: true });
  });

  it('unpaid: the demand after the due day, a reminder on day 5, and the stay ends on day 7', async () => {
    const b = await paidMonthly('promptpay');
    await app.rentPayments.sweep(at('2027-05-15'));
    expect(await month(b.id, 2)).toMatchObject({ status: 'due' });

    await app.rentPayments.sweep(at('2027-05-16'));
    expect(await month(b.id, 2)).toMatchObject({ status: 'late' });
    expect(sent('rent-demand').map((j) => [j.data.role, j.data.payBy, j.data.endsOn, j.data.declined])).toEqual([
      ['guest', 'Fri, May 21', 'Sat, May 22', false],
      ['host', 'Fri, May 21', 'Sat, May 22', false],
    ]);

    await app.rentPayments.sweep(at('2027-05-19'));
    expect(sent('rent-reminder')).toHaveLength(0);
    await app.rentPayments.sweep(at('2027-05-20'));
    expect(sent('rent-reminder')).toHaveLength(1);
    await app.rentPayments.sweep(at('2027-05-21'));
    expect(await month(b.id, 2)).toMatchObject({ status: 'late' });

    await app.rentPayments.sweep(at('2027-05-22'));
    // 7 of 31 days: ฿18,000 × 7 ÷ 31 = ฿4,064.52, to the baht ฿4,065; the host gets it less 5%.
    expect(await month(b.id, 2)).toMatchObject({ status: 'terminated', daysStayed: 7, rentOwed: 406_500, depositUsed: 406_500, stillOwed: 0 });
    expect(await month(b.id, 3)).toMatchObject({ status: 'void' });
    const [row] = await app.db.select().from(bookings).where(eq(bookings.id, b.id));
    expect(row).toMatchObject({ status: 'confirmed', checkOut: '2027-05-22', terminatedOn: '2027-05-22', nights: 37 });
    const [payout] = await app.db.select().from(payouts).where(and(eq(payouts.bookingId, b.id), isNotNull(payouts.rentPaymentId)));
    expect(payout).toMatchObject({ amount: 386_200 });
    expect(sent('stay-ended-unpaid').map((j) => j.data.role)).toEqual(['guest', 'host']);
    expect(await app.rent.schedule(guest, b.id)).toMatchObject({ terminatedOn: '2027-05-22', payableSeq: null, deposit: { held: 3_600_000, used: 406_500 } });

    // The dates after the end are open again.
    const other = await createUser(app.db, 'other');
    await expect(app.bookings.create(other, { listingId, checkIn: '2027-05-25', checkOut: '2027-05-28', guests: 1 }, at('2027-05-22'))).resolves.toBeDefined();

    // Money that arrives after the stay ended goes back.
    const m2 = await month(b.id, 2);
    await expect(app.rentPayments.confirm(m2.id, { provider: 'simulated', amount: 1_800_000, method: 'promptpay', last4: null, autopaid: false })).resolves.toBe('refunded');
  });

  it('a declined card gets the demand at once', async () => {
    const b = await paidMonthly();
    const stripe = app.moduleRef.get<StripeService, { client: unknown }>(StripeService);
    const declined = Object.assign(new Error('Your card was declined.'), { raw: { payment_intent: { id: 'pi_declined' } } });
    stripe.client = {
      customers: { create: jest.fn(async () => ({ id: 'cus_1' })) },
      paymentIntents: { create: jest.fn(async () => Promise.reject(declined)) },
    };
    try {
      await app.rentPayments.sweep(at('2027-05-15'));
    } finally {
      stripe.client = null;
    }
    expect(await month(b.id, 2)).toMatchObject({ status: 'late', declinedAt: expect.any(Date) });
    expect(sent('rent-demand')[0]?.data).toMatchObject({ role: 'guest', declined: true });
  });

  it('paying late keeps the stay, and the payout follows the payment', async () => {
    const b = await paidMonthly('promptpay');
    await app.rentPayments.sweep(at('2027-05-16'));
    const m2 = await month(b.id, 2);
    expect(m2.status).toBe('late');
    await app.rentPayments.confirm(m2.id, { provider: 'simulated', amount: 1_800_000, method: 'promptpay', last4: null, autopaid: false, paidAt: at('2027-05-18') });
    await app.rentPayments.sweep(at('2027-05-22'));
    expect(await month(b.id, 2)).toMatchObject({ status: 'paid' });
    const [row] = await app.db.select().from(bookings).where(eq(bookings.id, b.id));
    expect(row).toMatchObject({ checkOut: '2027-07-15', terminatedOn: null });
    const [payout] = await app.db.select().from(payouts).where(and(eq(payouts.bookingId, b.id), isNotNull(payouts.rentPaymentId)));
    expect(payout?.releaseAt).toEqual(at('2027-05-18'));
  });
});
