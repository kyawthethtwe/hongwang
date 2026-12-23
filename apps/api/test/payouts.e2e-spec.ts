/**
 * Payout ledger against real Postgres (M4): schedule on payment, release 24 h after check-in,
 * cancellations, fee deduction and the admin's bank transfer. Queues and email are mocks.
 *
 *   DATABASE_URL_TEST=postgres://hongwang:hongwang@localhost:5433/hongwang_test pnpm --filter @hongwang/api test:e2e
 */
import { PAYOUT_JOBS } from '@hongwang/shared';
import { eq, sql } from 'drizzle-orm';
import { AbilityFactory } from '../src/authz/ability';
import type { AuthUser } from '../src/common/auth';
import { ENV, type Env } from '../src/config/env';
import { adminAuditLog, hostLedgerEntries, payouts, users } from '../src/database/schema';
import { AdminPayoutsService } from '../src/modules/admin/admin-payouts.service';
import type { NotificationsService } from '../src/modules/notifications/notifications.service';
import { EarningsService } from '../src/modules/payouts/earnings.service';
import { PayoutAccounts } from '../src/modules/payouts/payout-accounts.service';
import { PayoutLedger } from '../src/modules/payouts/payout-ledger.service';
import { createBookingTestApp, type BookingTestApp } from './setup/booking-app';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createListing, createUser } from './setup/fixtures';

const skipReason = process.env[SKIP_ENV];
const describeDb = skipReason ? describe.skip : describe;

// 10:00 Bangkok, Mon Mar 1 2027. Stays are 3 nights at ฿1,200 + ฿300 cleaning: the host gets ฿3,720.
const NOW = new Date('2027-03-01T03:00:00Z');
const PAYOUT = 372000;
const at = (iso: string) => new Date(iso);

describeDb('Payouts (real Postgres)', () => {
  let app: BookingTestApp;
  let ledger: PayoutLedger;
  let accounts: PayoutAccounts;
  let earnings: EarningsService;
  let admin: AdminPayoutsService;
  let host: AuthUser;
  let guest: AuthUser;
  let staff: AuthUser;
  let listingId: string;

  beforeAll(async () => {
    app = await createBookingTestApp(testDatabaseUrl()!);
    ledger = app.moduleRef.get(PayoutLedger);
    accounts = app.moduleRef.get(PayoutAccounts);
    const abilities = new AbilityFactory();
    earnings = new EarningsService(app.db, abilities, accounts, ledger);
    admin = new AdminPayoutsService(app.db, app.moduleRef.get<Env>(ENV), abilities, accounts, app.notifications as unknown as NotificationsService);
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

  async function paidStay(checkIn: string, checkOut: string) {
    const b = await app.bookings.create(guest, { listingId, checkIn, checkOut, guests: 1 }, NOW);
    await app.payments.simulate(guest, b.id, NOW);
    const [p] = await app.db.select().from(payouts).where(eq(payouts.bookingId, b.id));
    return { bookingId: b.id, payout: p! };
  }

  const payoutOf = async (id: string) => (await app.db.select().from(payouts).where(eq(payouts.id, id)))[0]!;
  const entries = (hostId = host.id) => app.db.select({ kind: hostLedgerEntries.kind, amount: hostLedgerEntries.amount }).from(hostLedgerEntries).where(eq(hostLedgerEntries.hostId, hostId));
  const balance = async () => (await entries()).reduce((s, e) => s + e.amount, 0);

  async function verifiedAccount() {
    await accounts.save(host, { bank: 'kbank', accountName: 'Host No1', accountNumber: '1234567890' });
    await admin.verifyAccount(staff, host.id);
  }

  it('schedules the payout when the guest pays, released 24 hours after check-in', async () => {
    const { payout } = await paidStay('2027-03-10', '2027-03-13');
    expect(payout).toMatchObject({ status: 'scheduled', amount: PAYOUT, deducted: 0, hostId: host.id });
    expect(payout.releaseAt.toISOString()).toBe('2027-03-11T07:00:00.000Z');
    expect(app.queue.add).toHaveBeenCalledWith(PAYOUT_JOBS.release, { payoutId: payout.id }, expect.objectContaining({ jobId: `${PAYOUT_JOBS.release}-${payout.id}` }));
    // Paying again (a redelivered webhook) doesn't add a second payout.
    await app.payments.confirmPayment(payout.bookingId, { provider: 'simulated', amount: 429000, method: 'card', last4: '4242', paidAt: NOW });
    expect(await app.db.select().from(payouts)).toHaveLength(1);
  });

  it('releases once, when the clock reaches the release time', async () => {
    const { payout } = await paidStay('2027-03-10', '2027-03-13');
    await expect(ledger.release(payout.id, at('2027-03-11T06:59:00Z'))).resolves.toBe(false);
    expect(await ledger.sweep(at('2027-03-11T06:59:00Z'))).toBe(0);

    const releaseTime = at('2027-03-11T07:00:00Z');
    await expect(ledger.release(payout.id, releaseTime)).resolves.toBe(true);
    await expect(ledger.release(payout.id, releaseTime)).resolves.toBe(false);
    expect(await ledger.sweep(at('2027-03-12T00:00:00Z'))).toBe(0);
    expect(await payoutOf(payout.id)).toMatchObject({ status: 'released', releasedAt: releaseTime, deducted: 0 });
    expect(await entries()).toEqual([{ kind: 'stay_earning', amount: PAYOUT }]);
  });

  it('lets the sweep release what a delayed job missed', async () => {
    const a = await paidStay('2027-03-10', '2027-03-13');
    const b = await paidStay('2027-03-20', '2027-03-23');
    expect(await ledger.sweep(at('2027-03-15T00:00:00Z'))).toBe(1);
    expect((await payoutOf(a.payout.id)).status).toBe('released');
    expect((await payoutOf(b.payout.id)).status).toBe('scheduled');
  });

  it('lowers the payout on a partial refund and cancels it on a full one', async () => {
    const partial = await paidStay('2027-03-03', '2027-03-06');
    const full = await paidStay('2027-03-20', '2027-03-23');
    // Moderate policy, 2 days before check-in: half the nights and the cleaning go back.
    await app.bookings.cancel(guest, partial.bookingId, { reason: 'Plans changed' }, NOW);
    await app.bookings.cancel(guest, full.bookingId, { reason: 'Plans changed' }, NOW);
    expect(await payoutOf(partial.payout.id)).toMatchObject({ status: 'scheduled', amount: 171000 });
    expect(await payoutOf(full.payout.id)).toMatchObject({ status: 'cancelled' });
    expect(await entries()).toEqual([]);
  });

  it('takes a host’s cancellation fee off their next payout', async () => {
    const cancelled = await paidStay('2027-03-10', '2027-03-13');
    const next = await paidStay('2027-03-20', '2027-03-23');
    await app.bookings.cancel(host, cancelled.bookingId, { reason: 'Maintenance' }, NOW);
    expect((await payoutOf(cancelled.payout.id)).status).toBe('cancelled');
    expect(await entries()).toEqual([{ kind: 'cancellation_fee', amount: -37200 }]);
    expect((await earnings.earnings(host, NOW)).feesOwed).toBe(37200);

    await ledger.release(next.payout.id, at('2027-03-21T07:00:00Z'));
    expect(await payoutOf(next.payout.id)).toMatchObject({ status: 'released', deducted: 37200 });
    const dto = await earnings.earnings(host, NOW);
    expect(dto.feesOwed).toBe(0);
    expect(dto.upcomingPayouts).toEqual([expect.objectContaining({ id: next.payout.id, net: PAYOUT - 37200, status: 'released' })]);
  });

  it('reverses the earning when a released stay is refunded in full', async () => {
    const stay = await paidStay('2027-03-10', '2027-03-13');
    await ledger.release(stay.payout.id, at('2027-03-11T07:00:00Z'));
    await app.bookings.cancel(staff, stay.bookingId, { reason: 'Listing was not as described' }, at('2027-03-11T08:00:00Z'));
    expect((await payoutOf(stay.payout.id)).status).toBe('cancelled');
    expect(await entries()).toEqual(expect.arrayContaining([{ kind: 'stay_earning', amount: PAYOUT }, { kind: 'stay_reversal', amount: -PAYOUT }]));
    expect(await balance()).toBe(0);
  });

  it('sends a released payout only to a verified account, once', async () => {
    const stay = await paidStay('2027-03-10', '2027-03-13');
    await ledger.release(stay.payout.id, at('2027-03-11T07:00:00Z'));
    await expect(admin.markPaid(staff, stay.payout.id, { reference: 'DEMO-TRF-1' })).rejects.toMatchObject({ status: 409 });

    await verifiedAccount();
    expect(await admin.exportCsv(staff)).toContain('Kasikornbank,004,1234567890,Host No1,3720.00');
    const dto = await admin.markPaid(staff, stay.payout.id, { reference: 'DEMO-TRF-1' }, at('2027-03-12T03:00:00Z'));
    expect(dto).toMatchObject({ status: 'paid', reference: 'DEMO-TRF-1', net: PAYOUT, account: { last4: '7890', status: 'verified' } });
    expect(await balance()).toBe(0);
    expect(app.notifications.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ template: 'payout-sent', data: expect.objectContaining({ amount: '฿3,720', reference: 'DEMO-TRF-1' }) }));
    await expect(admin.markPaid(staff, stay.payout.id, { reference: 'DEMO-TRF-2' })).rejects.toMatchObject({ status: 409 });
    expect(await admin.exportCsv(staff)).not.toContain('1234567890');

    const audit = await app.db.select({ action: adminAuditLog.action }).from(adminAuditLog);
    expect(audit.map((a) => a.action).sort()).toEqual(['payout.mark_paid', 'payout_account.verify']);
    const dtoHost = await earnings.earnings(host, at('2027-03-15T00:00:00Z'));
    expect(dtoHost.paidThisMonth).toEqual({ month: '2027-03', amount: PAYOUT, count: 1 });
  });

  it('puts a failed transfer back on the list with retry', async () => {
    const stay = await paidStay('2027-03-10', '2027-03-13');
    await ledger.release(stay.payout.id, at('2027-03-11T07:00:00Z'));
    await verifiedAccount();
    await admin.markFailed(staff, stay.payout.id, { reason: 'Account closed' });
    expect(await payoutOf(stay.payout.id)).toMatchObject({ status: 'failed', failureReason: 'Account closed' });
    expect((await earnings.earnings(host, NOW)).upcoming).toEqual({ amount: PAYOUT, count: 1, nextReleaseAt: null });
    await admin.retry(staff, stay.payout.id);
    expect((await payoutOf(stay.payout.id)).status).toBe('released');
  });

  it('keeps bank details encrypted, sends a change back to pending and stops admins checking their own', async () => {
    await verifiedAccount();
    const [stored] = await app.db.execute<{ enc: string }>(sql`SELECT account_number_enc AS enc FROM host_payout_accounts`).then((r) => r.rows);
    expect(stored!.enc).not.toContain('1234567890');
    const changed = await accounts.save(host, { bank: 'scb', accountName: 'Host No1', accountNumber: '9876543210' });
    expect(changed).toMatchObject({ status: 'pending', last4: '3210', bankName: 'Siam Commercial Bank' });
    expect(app.notifications.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ template: 'payout-account-changed' }));

    await app.db.update(users).set({ kycStatus: 'verified' }).where(eq(users.id, staff.id));
    await accounts.save(staff, { bank: 'kbank', accountName: 'Staff No1', accountNumber: '1111111111' });
    await expect(admin.verifyAccount(staff, staff.id)).rejects.toMatchObject({ status: 403 });
  });

  it('never lets a ledger entry change', async () => {
    const stay = await paidStay('2027-03-10', '2027-03-13');
    await ledger.release(stay.payout.id, at('2027-03-11T07:00:00Z'));
    await expect(app.db.update(hostLedgerEntries).set({ amount: 1 })).rejects.toThrow();
    await expect(app.db.delete(hostLedgerEntries)).rejects.toThrow();
  });
});
