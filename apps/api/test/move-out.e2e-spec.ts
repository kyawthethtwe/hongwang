/**
 * Leaving early, staying longer and the deposit against real Postgres (M5, batch 3). The story is
 * the boards': Jan 15 – Apr 15, 2027 at ฿18,000 with a ฿36,000 deposit. The clock moves by passing `now`.
 *
 *   DATABASE_URL_TEST=postgres://hongwang:hongwang@localhost:5433/hongwang_test pnpm --filter @hongwang/api test:e2e
 */
import { addDays, ERROR_CODES } from '@hongwang/shared';
import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import { AbilityFactory } from '../src/authz/ability';
import type { AuthUser } from '../src/common/auth';
import { adminAuditLog, bookings, depositSettlements, disputes, hostLedgerEntries, listingBlocks, payments, payouts, rentPayments, stayExtensions } from '../src/database/schema';
import { StorageService } from '../src/infra/storage/storage.service';
import { AdminDisputesService } from '../src/modules/admin/admin-disputes.service';
import { DisputeEmails } from '../src/modules/disputes/dispute-emails.service';
import { DisputeSettlement } from '../src/modules/disputes/dispute-settlement.service';
import { Deposits } from '../src/modules/move-out/deposits.service';
import { PayoutLedger } from '../src/modules/payouts/payout-ledger.service';
import { createBookingTestApp, type BookingTestApp } from './setup/booking-app';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createListing, createUser } from './setup/fixtures';

const skipReason = process.env[SKIP_ENV];
const describeDb = skipReason ? describe.skip : describe;

const NOW = new Date('2026-12-20T03:00:00Z');
/** 10:00 Bangkok on a date. */
const at = (day: string) => new Date(`${day}T10:00:00+07:00`);
const MONTHLY = {
  monthlyEnabled: true,
  monthlyPrice: 1_800_000,
  monthlyDepositMonths: 2 as const,
  minMonths: 3,
  maxMonths: 6,
  electricityRate: 700,
  waterRate: 2000,
};

describeDb('Moving out of a monthly stay (real Postgres)', () => {
  let app: BookingTestApp;
  let admin: AdminDisputesService;
  let host: AuthUser;
  let guest: AuthUser;
  let listingId: string;

  beforeAll(async () => {
    app = await createBookingTestApp(testDatabaseUrl()!);
    admin = new AdminDisputesService(
      app.db,
      new AbilityFactory(),
      app.moduleRef.get(StorageService),
      app.moduleRef.get(DisputeSettlement),
      app.moduleRef.get(DisputeEmails),
      app.moduleRef.get(Deposits),
    );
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
  });

  /** A paid 3-month stay; the card pays months 2 and 3 on their due days. */
  async function stay(method: 'card' | 'promptpay' = 'card') {
    const b = await app.bookings.createMonthly(guest, { listingId, moveIn: '2027-01-15', months: 3, guests: 1, message: 'Hi, I start a job in Ari in January.' }, NOW);
    await app.bookings.approve(host, b.id, NOW);
    await app.payments.createIntent(guest, { bookingId: b.id, method }, NOW);
    await app.payments.simulate(guest, b.id, NOW);
    return b.id;
  }

  /** The stay on Mar 10: months 1 and 2 paid, month 3 due on Mar 15. */
  async function inMarch() {
    const id = await stay();
    await app.tick(at('2027-02-15'));
    await app.tick(at('2027-03-08'));
    return id;
  }

  /** The stay on its move-out day, Apr 15, with every month paid and the deposit open. */
  async function movedOut() {
    const id = await inMarch();
    await app.tick(at('2027-03-15'));
    await app.tick(at('2027-04-15'));
    return id;
  }

  const bookingOf = async (id: string) => (await app.db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
  const months = (id: string) => app.db.select().from(rentPayments).where(eq(rentPayments.bookingId, id)).orderBy(asc(rentPayments.seq));
  const checkoutPayment = async (id: string) => (await app.db.select().from(payments).where(and(eq(payments.bookingId, id), isNull(payments.rentPaymentId))))[0]!;
  const depositPayout = async (id: string) => (await app.db.select().from(payouts).where(and(eq(payouts.bookingId, id), isNotNull(payouts.depositSettlementId))))[0];
  const sent = (template: string) => app.notifications.sendEmail.mock.calls.filter(([job]) => job.template === template).map(([job]) => job);
  const kettle = (bookingId: string, amount = 65_000) => ({ label: 'Broken kettle', amount, reason: 'The base no longer heats.', photoKeys: [`deposits/${bookingId}/${host.id}/a.jpg`] });

  describe('leaving early', () => {
    it('moves check-out, charges the last month for the days stayed and opens the dates', async () => {
      const id = await inMarch();
      const before = await app.moveOut.view(guest, id, at('2027-03-10'));
      expect(before.leave).toEqual({ earliest: '2027-04-09', latest: '2027-04-14', paidUntil: '2027-03-15' });
      expect((await app.moveOut.view(host, id, at('2027-03-10'))).leave).toBeNull();
      await expect(app.moveOut.giveNotice(guest, id, { moveOut: '2027-04-08' }, at('2027-03-10'))).rejects.toMatchObject({ status: 400 });
      await expect(app.moveOut.giveNotice(host, id, { moveOut: '2027-04-09' }, at('2027-03-10'))).rejects.toMatchObject({ status: 403 });

      const after = await app.moveOut.giveNotice(guest, id, { moveOut: '2027-04-09' }, at('2027-03-10'));
      expect(after).toMatchObject({ checkOut: '2027-04-09', noticeGivenOn: '2027-03-10', leave: null, longer: null });
      expect(await bookingOf(id)).toMatchObject({ status: 'confirmed', checkOut: '2027-04-09', nights: 84 });
      expect((await months(id))[2]).toMatchObject({ periodEnd: '2027-04-09', amount: 1_451_600, status: 'due' });
      expect(sent('notice-given').map((j) => [j.data.role, j.data.moveOut, j.data.lastMonth.amount])).toEqual([
        ['guest', 'Fri, Apr 9', '฿14,516'],
        ['host', 'Fri, Apr 9', '฿14,516'],
      ]);

      // It's final, and Apr 9 – 15 can be booked by someone else.
      await expect(app.moveOut.giveNotice(guest, id, { moveOut: '2027-04-10' }, at('2027-03-10'))).rejects.toMatchObject({ status: 409 });
      await expect(app.moveOut.askLonger(guest, id, { months: 1 }, at('2027-03-10'))).rejects.toMatchObject({ status: 409 });
      const other = await createUser(app.db, 'other');
      await expect(app.bookings.create(other, { listingId, checkIn: '2027-04-10', checkOut: '2027-04-13', guests: 1 }, at('2027-03-10'))).resolves.toBeDefined();

      // The saved card pays the shorter month, and the host gets it less 5%.
      await app.tick(at('2027-03-15'));
      expect((await months(id))[2]).toMatchObject({ status: 'paid', autopaid: true });
      const [last] = await app.db.select().from(payouts).where(eq(payouts.rentPaymentId, (await months(id))[2]!.id));
      expect(last).toMatchObject({ amount: 1_379_000 });

      await app.tick(at('2027-04-09'));
      expect((await app.moveOut.view(host, id, at('2027-04-09'))).deposit).toMatchObject({ status: 'open', left: 3_600_000, sendBy: '2027-04-12' });
    });

    it('voids the later months, and keeps a month that is already paid', async () => {
      const id = await stay();
      expect((await app.moveOut.view(guest, id, at('2027-01-15'))).leave).toMatchObject({ earliest: '2027-02-15' });
      // Month 2 paid ahead from the link: the stay runs at least to its end.
      await app.rent.createIntent(guest, id, 2, 'card');
      await app.rent.simulate(guest, id, 2);
      expect((await app.moveOut.view(guest, id, at('2027-01-20'))).leave).toMatchObject({ earliest: '2027-03-15', paidUntil: '2027-03-15' });
      await app.moveOut.giveNotice(guest, id, { moveOut: '2027-03-15' }, at('2027-01-20'));
      expect((await months(id)).map((m) => [m.status, m.periodEnd, m.amount])).toEqual([
        ['paid', '2027-02-15', 1_800_000],
        ['paid', '2027-03-15', 1_800_000],
        ['void', '2027-04-15', 1_800_000],
      ]);
    });

    it('can’t be given before move-in or inside the last 30 days', async () => {
      const id = await stay();
      expect((await app.moveOut.view(guest, id, at('2027-01-10'))).leave).toBeNull();
      await expect(app.moveOut.giveNotice(guest, id, { moveOut: '2027-02-20' }, at('2027-01-10'))).rejects.toMatchObject({ status: 409 });
      await app.tick(at('2027-02-15'));
      await app.tick(at('2027-03-15'));
      expect((await app.moveOut.view(guest, id, at('2027-03-20'))).leave).toBeNull();
      await expect(app.moveOut.giveNotice(guest, id, { moveOut: '2027-04-14' }, at('2027-03-20'))).rejects.toMatchObject({ status: 409 });
    });

    it('refunds the difference when the full month is paid at the same moment', async () => {
      const id = await inMarch();
      await app.moveOut.giveNotice(guest, id, { moveOut: '2027-04-09' }, at('2027-03-10'));
      const last = (await months(id))[2]!;
      await expect(app.rentPayments.confirm(last.id, { provider: 'simulated', amount: 1_800_000, method: 'card', last4: '4242', autopaid: false })).resolves.toBe('paid');
      const [pay] = await app.db.select().from(payments).where(eq(payments.rentPaymentId, last.id));
      expect(pay).toMatchObject({ amount: 1_800_000, refundedAmount: 348_400, status: 'partially_refunded' });
    });

    it('takes an unpaid last month of a few days off the deposit on move-out day', async () => {
      const id = await stay('promptpay');
      await app.rent.createIntent(guest, id, 2, 'promptpay');
      await app.rent.simulate(guest, id, 2);
      // Notice on Feb 16 for Mar 18: month 3 is 3 days, Mar 15 – 18.
      await app.moveOut.giveNotice(guest, id, { moveOut: '2027-03-18' }, at('2027-02-16'));
      await app.tick(at('2027-03-16'));
      expect((await months(id))[2]).toMatchObject({ status: 'late', amount: 174_200 });
      expect(sent('rent-demand')[0]?.data).toMatchObject({ payBy: 'Wed, Mar 17', endsOn: 'Thu, Mar 18' });
      await app.tick(at('2027-03-18'));
      expect((await months(id))[2]).toMatchObject({ status: 'terminated', daysStayed: 3, depositUsed: 174_200, stillOwed: 0 });
      expect((await app.moveOut.view(guest, id, at('2027-03-18'))).deposit).toMatchObject({ status: 'open', usedForRent: 174_200, left: 3_425_800 });
    });
  });

  describe('staying longer', () => {
    it('adds the months when the host accepts, and autopay carries on', async () => {
      const id = await inMarch();
      const v = await app.moveOut.view(guest, id, at('2027-03-10'));
      expect(v.longer).toEqual({
        askBy: '2027-04-08',
        options: [
          { months: 1, until: '2027-05-15' },
          { months: 2, until: '2027-06-15' },
          { months: 3, until: '2027-07-15' },
        ],
      });
      const asked = await app.moveOut.askLonger(guest, id, { months: 2 }, at('2027-03-10'));
      expect(asked.extension).toMatchObject({ status: 'pending', months: 2, until: '2027-06-15', expiresAt: at('2027-03-11').toISOString() });
      expect(asked.longer).toBeNull();
      expect((await bookingOf(id)).checkOut).toBe('2027-04-15');
      expect(sent('stay-longer-request')[0]?.data).toMatchObject({ months: 2, until: 'Tue, Jun 15', monthlyPayout: '฿17,100' });
      await expect(app.moveOut.askLonger(guest, id, { months: 1 }, at('2027-03-10'))).rejects.toMatchObject({ status: 409 });
      await expect(app.moveOut.acceptLonger(guest, id, at('2027-03-10'))).rejects.toMatchObject({ status: 403 });

      const accepted = await app.moveOut.acceptLonger(host, id, at('2027-03-10'));
      expect(accepted).toMatchObject({ checkOut: '2027-06-15', extension: { status: 'accepted' } });
      expect(await bookingOf(id)).toMatchObject({ checkOut: '2027-06-15', months: 5, nights: 151 });
      expect((await months(id)).slice(3).map((m) => [m.seq, m.periodStart, m.periodEnd, m.dueOn, m.amount, m.status])).toEqual([
        [4, '2027-04-15', '2027-05-15', '2027-04-15', 1_800_000, 'due'],
        [5, '2027-05-15', '2027-06-15', '2027-05-15', 1_800_000, 'due'],
      ]);
      expect(sent('stay-longer-answer')[0]?.data).toMatchObject({ answer: 'accepted', until: 'Tue, Jun 15' });
      await expect(app.moveOut.acceptLonger(host, id, at('2027-03-10'))).rejects.toMatchObject({ status: 409 });

      await app.tick(at('2027-03-15'));
      await app.tick(at('2027-04-15'));
      expect((await months(id))[3]).toMatchObject({ status: 'paid', autopaid: true });
      expect((await app.moveOut.view(guest, id, at('2027-04-15'))).deposit?.status).toBe('held');
    });

    it('offers only free dates, and re-checks them when the host accepts', async () => {
      const id = await inMarch();
      await app.db.insert(listingBlocks).values({ listingId, date: '2027-06-20' });
      expect((await app.moveOut.view(guest, id, at('2027-03-10'))).longer?.options.map((o) => o.months)).toEqual([1, 2]);
      await expect(app.moveOut.askLonger(guest, id, { months: 3 }, at('2027-03-10'))).rejects.toMatchObject({ code: ERROR_CODES.datesUnavailable });

      await app.moveOut.askLonger(guest, id, { months: 1 }, at('2027-03-10'));
      const other = await createUser(app.db, 'other');
      await app.bookings.create(other, { listingId, checkIn: '2027-04-20', checkOut: '2027-04-23', guests: 1 }, at('2027-03-10')).then((b) => app.payments.simulate(other, b.id, at('2027-03-10')));
      await expect(app.moveOut.acceptLonger(host, id, at('2027-03-10'))).rejects.toMatchObject({ code: ERROR_CODES.datesUnavailable });
      expect(await bookingOf(id)).toMatchObject({ checkOut: '2027-04-15', months: 3 });
      expect(await months(id)).toHaveLength(3);
      expect((await app.moveOut.view(host, id, at('2027-03-10'))).extension?.status).toBe('pending');
    });

    it('changes nothing when the host declines or doesn’t answer in 24 hours', async () => {
      const id = await inMarch();
      await app.moveOut.askLonger(guest, id, { months: 1 }, at('2027-03-10'));
      expect((await app.moveOut.declineLonger(host, id, at('2027-03-10'))).extension?.status).toBe('declined');
      await app.moveOut.askLonger(guest, id, { months: 1 }, at('2027-03-11'));
      await expect(app.moveOut.acceptLonger(host, id, at('2027-03-12'))).rejects.toMatchObject({ status: 409 });
      await app.tick(at('2027-03-12'));
      expect((await app.moveOut.view(guest, id, at('2027-03-12'))).extension?.status).toBe('expired');
      expect(sent('stay-longer-answer').map((j) => j.data.answer)).toEqual(['declined', 'expired']);
      expect((await bookingOf(id)).checkOut).toBe('2027-04-15');
    });

    it('closes 7 days before move-out, and notice withdraws a waiting request', async () => {
      const id = await inMarch();
      await app.moveOut.askLonger(guest, id, { months: 1 }, at('2027-03-10'));
      await app.moveOut.giveNotice(guest, id, { moveOut: '2027-04-09' }, at('2027-03-10'));
      const [x] = await app.db.select().from(stayExtensions).where(eq(stayExtensions.bookingId, id));
      expect(x?.status).toBe('withdrawn');
      await expect(app.moveOut.acceptLonger(host, id, at('2027-03-10'))).rejects.toMatchObject({ status: 409 });
      await app.tick(at('2027-03-12'));
      expect(sent('stay-longer-answer')).toHaveLength(0);
    });

    it('is refused in the last 7 days', async () => {
      const id = await inMarch();
      await app.tick(at('2027-03-15'));
      expect((await app.moveOut.view(guest, id, at('2027-04-08'))).longer).not.toBeNull();
      expect((await app.moveOut.view(guest, id, at('2027-04-09'))).longer).toBeNull();
      await expect(app.moveOut.askLonger(guest, id, { months: 1 }, at('2027-04-09'))).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('the deposit', () => {
    it('goes back in full when the host sends nothing in 3 days', async () => {
      const id = await movedOut();
      expect(sent('deposit-open')[0]?.data).toMatchObject({ deposit: '฿36,000', sendBy: 'Sun, Apr 18' });
      await app.tick(at('2027-04-18'));
      expect((await app.moveOut.view(guest, id, at('2027-04-18'))).deposit?.status).toBe('open');
      await app.tick(at('2027-04-19'));
      expect((await app.moveOut.view(guest, id, at('2027-04-19'))).deposit).toMatchObject({ status: 'settled', kept: 0, refunded: 3_600_000 });
      expect(await checkoutPayment(id)).toMatchObject({ amount: 5_400_000, refundedAmount: 3_600_000, status: 'partially_refunded' });
      expect(await depositPayout(id)).toBeUndefined();
      expect(sent('deposit-settled').map((j) => [j.data.role, j.data.reason, j.data.back])).toEqual([
        ['guest', 'nothing_sent', '฿36,000'],
        ['host', 'nothing_sent', '฿36,000'],
      ]);
      // Another run changes nothing.
      await app.tick(at('2027-04-20'));
      expect((await checkoutPayment(id)).refundedAmount).toBe(3_600_000);
      expect(sent('deposit-settled')).toHaveLength(2);
    });

    it('takes off what the guest agrees to; the host gets it with no fee', async () => {
      const id = await movedOut();
      await expect(app.moveOut.sendItems(guest, id, { items: [kettle(id)] }, at('2027-04-15'))).rejects.toMatchObject({ status: 403 });
      await expect(app.moveOut.sendItems(host, id, { items: [kettle(id, 3_600_100)] }, at('2027-04-15'))).rejects.toMatchObject({ status: 400 });
      await expect(app.moveOut.sendItems(host, id, { items: [{ ...kettle(id), photoKeys: ['deposits/other/a.jpg'] }] }, at('2027-04-15'))).rejects.toMatchObject({ status: 400 });
      await expect(app.moveOut.sendItems(host, id, { items: [{ ...kettle(id), photoKeys: [`deposits/${id}/${host.id}/missing.jpg`] }] }, at('2027-04-15'))).rejects.toMatchObject({ status: 400 });

      await app.moveOut.sendItems(host, id, { items: [kettle(id)] }, at('2027-04-15'));
      const v = await app.moveOut.view(guest, id, at('2027-04-15'));
      expect(v.deposit).toMatchObject({ status: 'proposed', respondBy: '2027-04-18', itemsTotal: 65_000, items: [{ label: 'Broken kettle', photos: [{ url: expect.stringContaining('/a.jpg') }] }] });
      expect(sent('deposit-items')[0]?.data).toMatchObject({ back: '฿35,350', respondBy: 'Sun, Apr 18' });
      await expect(app.moveOut.sendItems(host, id, { items: [kettle(id)] }, at('2027-04-15'))).rejects.toMatchObject({ status: 409 });

      const agreed = await app.moveOut.agreeDeposit(guest, id, at('2027-04-16'));
      expect(agreed.deposit).toMatchObject({ status: 'settled', answer: 'agreed', kept: 65_000, refunded: 3_535_000 });
      const p = await depositPayout(id);
      expect(p).toMatchObject({ amount: 65_000, status: 'scheduled', releaseAt: at('2027-04-16') });
      await app.moduleRef.get(PayoutLedger).release(p!.id, at('2027-04-16'));
      const entries = await app.db.select().from(hostLedgerEntries).where(eq(hostLedgerEntries.payoutId, p!.id));
      expect(entries.map((e) => [e.kind, e.amount])).toEqual([['stay_earning', 65_000]]);
      await expect(app.moveOut.agreeDeposit(guest, id, at('2027-04-16'))).rejects.toMatchObject({ status: 409 });
      // The stay's own payout is still the one on the reservation.
      expect((await app.bookings.get(host, id)).payout?.amount).toBe(1_710_000);
    });

    it('counts no answer in 3 days as agreed, within 7 days of move-out', async () => {
      const id = await movedOut();
      await app.moveOut.sendItems(host, id, { items: [kettle(id)] }, at('2027-04-18'));
      await app.tick(at('2027-04-21'));
      expect((await app.moveOut.view(guest, id, at('2027-04-21'))).deposit?.status).toBe('proposed');
      await app.tick(at(addDays('2027-04-15', 7)));
      expect((await app.moveOut.view(guest, id, at('2027-04-22'))).deposit).toMatchObject({ status: 'settled', answer: 'no_answer', kept: 65_000, refunded: 3_535_000 });
    });

    it('goes to our team when the guest disagrees, and the admin decides what the host keeps', async () => {
      const id = await movedOut();
      const staff = { ...(await createUser(app.db, 'staff')), role: 'admin' as const };
      await app.moveOut.sendItems(host, id, { items: [kettle(id)] }, at('2027-04-15'));
      const v = await app.moveOut.disputeDeposit(guest, id, { message: 'The kettle was already broken when I moved in.' }, at('2027-04-16'));
      expect(v.deposit).toMatchObject({ status: 'disputed', dispute: { ref: 'DP-1001', message: 'The kettle was already broken when I moved in.', note: null } });
      expect(sent('dispute-opened')[0]?.data).toMatchObject({ kind: 'deposit', amount: '฿650' });
      // The deadline no longer settles it, and it isn't a problem report about the stay.
      await app.tick(at('2027-04-25'));
      expect((await app.moveOut.view(guest, id, at('2027-04-25'))).deposit?.status).toBe('disputed');
      expect((await app.bookings.get(guest, id)).dispute).toBeNull();
      expect((await app.bookings.get(host, id)).payout?.status).not.toBe('on_hold');

      const list = await admin.list(staff, 'open');
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ source: 'deposit', disputedAmount: 65_000 });
      const d = list[0]!;
      expect((await admin.detail(staff, d.id)).deposit).toMatchObject({ left: 3_600_000, itemsTotal: 65_000, items: [{ label: 'Broken kettle' }] });
      const note = 'The kettle was old, so half its price comes off.';
      await expect(admin.decide(staff, d.id, { decision: 'full', note })).rejects.toMatchObject({ code: ERROR_CODES.invalidTransition });
      await expect(admin.decideDeposit(staff, d.id, { keep: 70_000, note })).rejects.toMatchObject({ status: 400 });

      const decided = await admin.decideDeposit(staff, d.id, { keep: 30_000, note }, at('2027-04-26'));
      expect(decided).toMatchObject({ status: 'decided', decision: 'partial', hostAmount: 30_000, refundAmount: 3_570_000 });
      expect((await app.moveOut.view(guest, id, at('2027-04-26'))).deposit).toMatchObject({ status: 'settled', kept: 30_000, refunded: 3_570_000, dispute: { note } });
      expect(await depositPayout(id)).toMatchObject({ amount: 30_000 });
      expect(sent('deposit-settled')[0]?.data).toMatchObject({ reason: 'decided', note });
      expect(sent('dispute-decided')).toHaveLength(0);
      expect(await app.db.select().from(adminAuditLog)).toHaveLength(1);
      await expect(admin.decideDeposit(staff, d.id, { keep: 0, note })).rejects.toMatchObject({ code: ERROR_CODES.invalidTransition });
    });

    it('settles what unpaid rent left of the deposit', async () => {
      const id = await stay('promptpay');
      await app.tick(at('2027-02-16'));
      await app.tick(at('2027-02-22'));
      // 7 of 28 days: ฿4,500 off the deposit.
      expect((await app.moveOut.view(host, id, at('2027-02-22'))).deposit).toMatchObject({ status: 'open', usedForRent: 450_000, left: 3_150_000, sendBy: '2027-02-25' });
      await app.tick(at('2027-02-26'));
      expect((await app.moveOut.view(guest, id, at('2027-02-26'))).deposit).toMatchObject({ status: 'settled', refunded: 3_150_000 });
      expect((await checkoutPayment(id)).refundedAmount).toBe(3_150_000);
    });

    it('waits while the bank looks at a chargeback, and has nothing to settle after a lost one', async () => {
      const id = await movedOut();
      const [cb] = await app.db.insert(disputes).values({ bookingId: id, source: 'chargeback', stripeDisputeId: 'dp_1', disputedAmount: 5_400_000 }).returning();
      await app.tick(at('2027-04-19'));
      const [open] = await app.db.select().from(depositSettlements).where(eq(depositSettlements.bookingId, id));
      expect(open?.status).toBe('open');
      await app.db.update(disputes).set({ status: 'decided', decision: 'full' }).where(eq(disputes.id, cb!.id));
      await app.tick(at('2027-04-20'));
      expect((await app.moveOut.view(guest, id, at('2027-04-20'))).deposit).toMatchObject({ status: 'settled', kept: 0, refunded: 0 });
    });

    it('has no deposit part for a stay without one', async () => {
      listingId = (await createListing(app.db, host.id, { ...MONTHLY, monthlyDepositMonths: 0 as const })).id;
      const id = await movedOut();
      expect((await app.moveOut.view(guest, id, at('2027-04-15'))).deposit).toBeNull();
      expect(await app.db.select().from(depositSettlements)).toHaveLength(0);
    });
  });
});
