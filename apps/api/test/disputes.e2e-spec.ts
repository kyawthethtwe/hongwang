/**
 * Disputes against real Postgres (M4): the guest's report holds the payout, the admin's decision
 * refunds and releases the rest, and card chargebacks settle it. Queues, email and storage are mocks.
 *
 *   DATABASE_URL_TEST=postgres://hongwang:hongwang@localhost:5433/hongwang_test pnpm --filter @hongwang/api test:e2e
 */
import { eq } from 'drizzle-orm';
import type Stripe from 'stripe';
import { AbilityFactory } from '../src/authz/ability';
import type { AuthUser } from '../src/common/auth';
import { adminAuditLog, bookings, disputes, hostLedgerEntries, payments, payouts, users } from '../src/database/schema';
import type { StorageService } from '../src/infra/storage/storage.service';
import { AdminDisputesService } from '../src/modules/admin/admin-disputes.service';
import { BookingReadService } from '../src/modules/bookings/booking-read.service';
import { Chargebacks } from '../src/modules/disputes/chargebacks.service';
import { DisputeEmails } from '../src/modules/disputes/dispute-emails.service';
import { DisputeSettlement } from '../src/modules/disputes/dispute-settlement.service';
import { DisputesService } from '../src/modules/disputes/disputes.service';
import { Deposits } from '../src/modules/move-out/deposits.service';
import { PayoutLedger } from '../src/modules/payouts/payout-ledger.service';
import { createBookingTestApp, type BookingTestApp } from './setup/booking-app';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createListing, createUser } from './setup/fixtures';

const skipReason = process.env[SKIP_ENV];
const describeDb = skipReason ? describe.skip : describe;

// Booked on Mon Mar 1 2027. 3 nights at ฿1,200 + ฿300 cleaning + ฿390 service fee = ฿4,290; the host gets ฿3,720.
const BOOKED = new Date('2027-03-01T03:00:00Z');
const PAID = 429000;
const PAYOUT = 372000;
const CHECK_IN = '2027-03-10';
// Check-in is 14:00 Bangkok (07:00Z); the payout releases (and the window closes) 24 hours later.
const DURING = new Date('2027-03-10T13:00:00Z');
const RELEASE = new Date('2027-03-11T07:00:00Z');
const REPORT = { reason: 'not_working' as const, description: 'The air-con isn’t cooling and the room is 31 degrees.', photoKeys: [] };

const storage = {
  newKey: (prefix: string) => `${prefix}photo.jpg`,
  createPrivateUploadTarget: async (key: string) => ({ uploadUrl: 'http://upload.test', method: 'PUT' as const, headers: {}, key, publicUrl: '' }),
  existsPrivate: async () => true,
  privateReadUrl: async (key: string) => `http://files.test/${key}`,
} as unknown as StorageService;

describeDb('Disputes (real Postgres)', () => {
  let app: BookingTestApp;
  let ledger: PayoutLedger;
  let reports: DisputesService;
  let admin: AdminDisputesService;
  let chargebacks: Chargebacks;
  let host: AuthUser;
  let guest: AuthUser;
  let staff: AuthUser;
  let listingId: string;

  beforeAll(async () => {
    app = await createBookingTestApp(testDatabaseUrl()!);
    ledger = app.moduleRef.get(PayoutLedger);
    const abilities = new AbilityFactory();
    const emails = app.moduleRef.get(DisputeEmails);
    reports = new DisputesService(app.db, abilities, storage, ledger, app.moduleRef.get(BookingReadService), emails);
    admin = new AdminDisputesService(app.db, abilities, storage, app.moduleRef.get(DisputeSettlement), emails, app.moduleRef.get(Deposits));
    chargebacks = app.moduleRef.get(Chargebacks);
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await truncateAll(app.db);
    jest.clearAllMocks();
    host = await createUser(app.db, 'host');
    guest = await createUser(app.db, 'guest');
    staff = { ...(await createUser(app.db, 'staff')), role: 'admin' };
    await app.db.update(users).set({ kycStatus: 'verified' }).where(eq(users.id, host.id));
    listingId = (await createListing(app.db, host.id)).id;
  });

  async function paidStay(checkIn = CHECK_IN, checkOut = '2027-03-13') {
    const b = await app.bookings.create(guest, { listingId, checkIn, checkOut, guests: 1 }, BOOKED);
    await app.payments.simulate(guest, b.id, BOOKED);
    const [p] = await app.db.select().from(payouts).where(eq(payouts.bookingId, b.id));
    return { bookingId: b.id, payoutId: p!.id };
  }

  const payoutOf = async (id: string) => (await app.db.select().from(payouts).where(eq(payouts.id, id)))[0]!;
  const bookingOf = async (id: string) => (await app.db.select().from(bookings).where(eq(bookings.id, id)))[0]!;
  const paymentOf = async (id: string) => (await app.db.select().from(payments).where(eq(payments.bookingId, id)))[0]!;
  const entries = () => app.db.select({ kind: hostLedgerEntries.kind, amount: hostLedgerEntries.amount }).from(hostLedgerEntries).where(eq(hostLedgerEntries.hostId, host.id));
  const emailsSent = () => app.notifications.sendEmail.mock.calls.map((c: unknown[]) => (c[0] as { template: string; to: string }).template);

  async function report(bookingId: string, now = DURING) {
    const dto = await reports.open(guest, bookingId, REPORT, now);
    const [d] = await app.db.select().from(disputes).where(eq(disputes.bookingId, bookingId));
    return { dto, id: d!.id };
  }

  it('opens only from the check-in day until the payout releases', async () => {
    const { bookingId } = await paidStay();
    await expect(reports.open(guest, bookingId, REPORT, new Date('2027-03-09T12:00:00Z'))).rejects.toMatchObject({ status: 409 });
    await expect(reports.open(guest, bookingId, REPORT, RELEASE)).rejects.toMatchObject({ status: 409 });
    await expect(reports.open(host, bookingId, REPORT, DURING)).rejects.toMatchObject({ status: 403 });

    const before = await app.bookings.get(guest, bookingId);
    expect(before.reportWindow).toEqual({ opensAt: '2027-03-09T17:00:00.000Z', closesAt: RELEASE.toISOString() });
    const { dto } = await report(bookingId);
    expect(dto.dispute).toMatchObject({ ref: 'DP-1001', status: 'open', reason: 'not_working' });
    expect(dto.reportWindow).toBeNull();
    await expect(reports.open(guest, bookingId, REPORT, DURING)).rejects.toMatchObject({ status: 409 });
    expect(emailsSent()).toContain('dispute-opened');
  });

  it('holds the payout: release and the sweep skip it, and nobody can cancel', async () => {
    const { bookingId, payoutId } = await paidStay();
    await report(bookingId);
    expect(await payoutOf(payoutId)).toMatchObject({ status: 'on_hold', amount: PAYOUT });
    await expect(ledger.release(payoutId, RELEASE)).resolves.toBe(false);
    expect(await ledger.sweep(new Date('2027-03-12T00:00:00Z'))).toBe(0);
    await expect(app.bookings.cancel(host, bookingId, { reason: 'Burst pipe' }, DURING)).rejects.toMatchObject({ status: 409 });
    expect(await entries()).toEqual([]);
  });

  it('partial: refunds two nights and the cleaning fee, then releases the rest (the release time passed)', async () => {
    const { bookingId, payoutId } = await paidStay();
    const { id } = await report(bookingId);
    const after = new Date('2027-03-12T02:00:00Z');
    const d = await admin.decide(staff, id, { decision: 'partial', nights: 2, cleaning: true, note: 'The air-con was broken for two nights.' }, after);

    // 2 nights (฿2,400) + cleaning (฿300) back; the host keeps 1 night less 5%: ฿1,140.
    expect(d).toMatchObject({ status: 'decided', decision: 'partial', refundAmount: 270000, hostAmount: 114000 });
    expect(await bookingOf(bookingId)).toMatchObject({ refundAmount: 270000, status: 'confirmed' });
    expect(await paymentOf(bookingId)).toMatchObject({ refundedAmount: 270000, status: 'partially_refunded' });
    expect(await payoutOf(payoutId)).toMatchObject({ status: 'released', amount: 114000 });
    expect(await entries()).toEqual([{ kind: 'stay_earning', amount: 114000 }]);
    expect(emailsSent().filter((t) => t === 'dispute-decided')).toHaveLength(2);
    const [audit] = await app.db.select().from(adminAuditLog);
    expect(audit).toMatchObject({ action: 'dispute.decide', targetType: 'dispute', targetId: id, adminId: staff.id });
    await expect(admin.decide(staff, id, { decision: 'full', note: 'Changed my mind here' }, after)).rejects.toMatchObject({ status: 409 });
  });

  it('full: everything back to the guest and no payout', async () => {
    const { bookingId, payoutId } = await paidStay();
    const { id } = await report(bookingId);
    await admin.decide(staff, id, { decision: 'full', note: 'The room had no water all stay.' }, DURING);
    expect(await paymentOf(bookingId)).toMatchObject({ refundedAmount: PAID, status: 'refunded' });
    expect(await payoutOf(payoutId)).toMatchObject({ status: 'cancelled' });
  });

  it('none: the payout goes back to scheduled and releases on time', async () => {
    const { bookingId, payoutId } = await paidStay();
    const { id } = await report(bookingId);
    await admin.decide(staff, id, { decision: 'none', note: 'The host fixed it within the hour.' }, DURING);
    expect(await payoutOf(payoutId)).toMatchObject({ status: 'scheduled', amount: PAYOUT });
    // The decision settled the money, so nobody can cancel (and refund) afterwards.
    await expect(app.bookings.cancel(host, bookingId, { reason: 'Burst pipe' }, DURING)).rejects.toMatchObject({ status: 409 });
    await expect(ledger.release(payoutId, RELEASE)).resolves.toBe(true);
    expect((await payoutOf(payoutId)).status).toBe('released');
  });

  it('admins can’t decide disputes about their own stays, and the detail shows the evidence', async () => {
    const { bookingId } = await paidStay();
    const { id } = await report(bookingId);
    const hostAdmin = { ...host, role: 'admin' as const };
    await expect(admin.decide(hostAdmin, id, { decision: 'none', note: 'Nothing wrong here.' }, DURING)).rejects.toMatchObject({ status: 403 });
    const detail = await admin.detail(staff, id);
    expect(detail).toMatchObject({ ref: 'DP-1001', guestPaid: PAID, payout: { status: 'on_hold', amount: PAYOUT }, paid: { nights: 3 } });
    expect(detail.checkInAt).toBe('2027-03-10T07:00:00.000Z');
    expect(await admin.list(staff, 'open')).toHaveLength(1);
  });

  describe('card chargebacks', () => {
    const dispute = (status: Stripe.Dispute.Status) => ({ id: 'dp_test_1', payment_intent: 'pi_test_1', charge: 'ch_test_1', amount: PAID, status }) as unknown as Stripe.Dispute;
    const stripe = {} as Stripe;

    async function cardStay() {
      const stay = await paidStay();
      await app.db.update(payments).set({ provider: 'stripe', stripePaymentIntentId: 'pi_test_1' }).where(eq(payments.bookingId, stay.bookingId));
      return stay;
    }

    it('a lost chargeback after release takes the payout back', async () => {
      const { payoutId } = await cardStay();
      await ledger.release(payoutId, RELEASE);
      await chargebacks.opened(stripe, dispute('needs_response'), new Date('2027-03-12T00:00:00Z'));
      await chargebacks.opened(stripe, dispute('needs_response'), new Date('2027-03-12T00:00:00Z'));
      expect(await app.db.select().from(disputes)).toHaveLength(1);
      expect((await payoutOf(payoutId)).status).toBe('on_hold');

      await chargebacks.closed(stripe, dispute('lost'), new Date('2027-03-20T00:00:00Z'));
      expect(await payoutOf(payoutId)).toMatchObject({ status: 'cancelled' });
      expect(await entries()).toEqual(expect.arrayContaining([{ kind: 'stay_earning', amount: PAYOUT }, { kind: 'chargeback', amount: -PAYOUT }]));
      const [d] = await app.db.select().from(disputes);
      expect(d).toMatchObject({ status: 'decided', decision: 'full', refundAmount: PAID, hostAmount: 0 });
      await expect(admin.decide(staff, d!.id, { decision: 'none', note: 'Not ours to decide' }, DURING)).rejects.toMatchObject({ status: 409 });
    });

    it('a won chargeback puts the payout back where it was', async () => {
      const { payoutId } = await cardStay();
      await chargebacks.opened(stripe, dispute('needs_response'), DURING);
      expect((await payoutOf(payoutId)).status).toBe('on_hold');
      await chargebacks.closed(stripe, dispute('won'), new Date('2027-03-20T00:00:00Z'));
      // The release time passed during the hold, so it goes out right away.
      expect(await payoutOf(payoutId)).toMatchObject({ status: 'released', amount: PAYOUT });
    });

    it('a lost chargeback on a paid payout leaves a debt the next release takes', async () => {
      const first = await cardStay();
      await ledger.release(first.payoutId, RELEASE);
      await app.db.update(payouts).set({ status: 'paid', paidAt: RELEASE }).where(eq(payouts.id, first.payoutId));
      await app.db.insert(hostLedgerEntries).values({ hostId: host.id, kind: 'payout_sent', amount: -PAYOUT, payoutId: first.payoutId, bookingId: first.bookingId });
      await chargebacks.closed(stripe, dispute('lost'), new Date('2027-03-20T00:00:00Z'));
      expect((await payoutOf(first.payoutId)).status).toBe('paid');

      const next = await paidStay('2027-04-10', '2027-04-13');
      await ledger.release(next.payoutId, new Date('2027-04-11T07:00:00Z'));
      // The whole next payout went to the debt.
      expect(await payoutOf(next.payoutId)).toMatchObject({ status: 'paid', deducted: PAYOUT });
    });
  });
});
