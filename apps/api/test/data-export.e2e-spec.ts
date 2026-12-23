/** "Download your data" against real Postgres: what's in the ZIP, one request a day, and when the file goes away. */
import { DATA_EXPORT_KEEP_DAYS } from '@hongwang/shared';
import { eq } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
import type { AuthUser } from '../src/common/auth';
import { ENV } from '../src/config/env';
import { dataExports, hostPayoutAccounts, messages, messageThreads, users } from '../src/database/schema';
import { StorageService } from '../src/infra/storage/storage.service';
import { DataExportProcessor } from '../src/modules/data-export/data-export.processor';
import { DataExportsService } from '../src/modules/data-export/data-export.service';
import type { NotificationsService } from '../src/modules/notifications/notifications.service';
import { createBookingTestApp, storedFiles, type BookingTestApp } from './setup/booking-app';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createListing, createUser } from './setup/fixtures';

const describeDb = process.env[SKIP_ENV] ? describe.skip : describe;
const NOW = new Date('2026-12-20T03:00:00Z');
const DAY = 86_400_000;
const later = (ms: number) => new Date(NOW.getTime() + ms);

describeDb('Download your data (real Postgres)', () => {
  let app: BookingTestApp;
  let service: DataExportsService;
  let worker: DataExportProcessor;
  let host: AuthUser;
  let guest: AuthUser;
  const queue = { add: jest.fn(async () => ({})) };

  beforeAll(async () => {
    app = await createBookingTestApp(testDatabaseUrl()!);
    const storage = app.moduleRef.get(StorageService, { strict: false });
    service = new DataExportsService(app.db, storage, queue as never);
    worker = new DataExportProcessor(app.db, app.moduleRef.get(ENV, { strict: false }), storage, app.notifications as unknown as NotificationsService);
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

  const exportId = async (user: AuthUser) => (await app.db.select().from(dataExports).where(eq(dataExports.userId, user.id)))[0]!.id;
  async function filesFor(user: AuthUser) {
    await service.request(user.id, NOW);
    expect(await worker.build(await exportId(user), NOW)).toBe(true);
    const zip = [...storedFiles.entries()].find(([key]) => key.startsWith(`exports/${user.id}/`))![1];
    return Object.fromEntries(Object.entries(unzipSync(zip)).map(([name, data]) => [name, strFromU8(data)]));
  }

  it('holds the person’s own data and nobody else’s private details', async () => {
    const listing = await createListing(app.db, host.id, { instantBook: true });
    const b = await app.bookings.create(guest, { listingId: listing.id, checkIn: '2027-02-10', checkOut: '2027-02-13', guests: 1 }, NOW);
    const [thread] = await app.db.insert(messageThreads).values({ listingId: listing.id, guestId: guest.id, hostId: host.id, lastMessageAt: NOW }).returning();
    await app.db.insert(messages).values([
      { threadId: thread!.id, senderId: guest.id, body: '=HYPERLINK("http://x.test")', bodyMasked: '=HYPERLINK("http://x.test")' },
      { threadId: thread!.id, senderId: host.id, body: 'Mail me at secret@host.test', bodyMasked: 'Mail me at [hidden]', hasMaskedContact: true },
    ]);
    await app.db.insert(hostPayoutAccounts).values({ userId: host.id, bank: 'kbank', accountName: 'Host', accountNumberEnc: 'enc-secret', accountLast4: '1234' });

    const before = await filesFor(guest);
    expect(Object.keys(before)).toEqual(['profile.csv', 'bookings.csv', 'payments.csv', 'messages.csv', 'reviews.csv']);
    expect(before['profile.csv']).toContain('guest-1@e2e.test');
    expect(before['bookings.csv']).toContain(b.ref);
    expect(before['messages.csv']).toContain('Mail me at [hidden]');
    // Kept as text, so a spreadsheet doesn't run it.
    expect(before['messages.csv']).toContain(`'=HYPERLINK`);
    expect(before['payments.csv']!.trim().split('\r\n')).toHaveLength(1);
    expect(JSON.stringify(before)).not.toMatch(/host-1@e2e\.test|secret@host|FULL ADDRESS/);

    await app.payments.simulate(guest, b.id, NOW);
    const hosts = await filesFor(host);
    expect(hosts['listings.csv']).toContain(listing.title);
    expect(hosts['bookings.csv']).toContain(`${b.ref},host,`);
    expect(hosts['payouts.csv']).toContain(b.ref);
    // A confirmed booking shows contact details, as in the inbox.
    expect(hosts['messages.csv']).toContain('secret@host.test');
    expect(JSON.stringify(hosts)).not.toMatch(/guest-1@e2e\.test|enc-secret|1234/);
  });

  it('allows one a day, emails a link without a file, and deletes the file after 7 days', async () => {
    await expect(service.latest(guest.id, NOW)).resolves.toBeNull();
    await expect(service.link(guest.id, NOW)).rejects.toMatchObject({ status: 404 });
    const results = await Promise.allSettled([service.request(guest.id, NOW), service.request(guest.id, NOW)]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(queue.add).toHaveBeenCalledTimes(1);
    await expect(service.latest(guest.id, NOW)).resolves.toMatchObject({ status: 'preparing', nextRequestAt: later(DAY).toISOString() });

    const id = await exportId(guest);
    await worker.build(id, NOW);
    expect(await worker.build(id, NOW)).toBe(false);
    expect(app.notifications.sendEmail).toHaveBeenCalledTimes(1);
    const [job] = app.notifications.sendEmail.mock.calls[0]!;
    expect(job).toMatchObject({ template: 'data-export-ready', to: 'guest-1@e2e.test', data: { accountUrl: 'http://localhost:3000/account?section=privacy' } });
    await expect(service.link(guest.id, NOW)).resolves.toEqual({ url: expect.stringContaining(`exports/${guest.id}/${id}.zip`) });
    await expect(service.latest(host.id, NOW)).resolves.toBeNull();

    const end = later(DATA_EXPORT_KEEP_DAYS * DAY);
    expect(await worker.cleanup(later(DAY))).toBe(0);
    await expect(service.link(guest.id, end)).rejects.toMatchObject({ status: 404 });
    expect(await worker.cleanup(end)).toBe(1);
    expect(storedFiles.size).toBe(0);
    await expect(service.latest(guest.id, end)).resolves.toMatchObject({ status: 'expired', nextRequestAt: null });
    await expect(service.request(guest.id, end)).resolves.toMatchObject({ status: 'preparing' });
  });

  it('can be asked for again when making it failed, and goes away with the account', async () => {
    await service.request(guest.id, NOW);
    const id = await exportId(guest);
    const job = (attemptsMade: number) => ({ name: 'data-export-build', data: { exportId: id }, attemptsMade, opts: { attempts: 3 } }) as never;
    await worker.onFailed(job(2), new Error('no disk'));
    await expect(service.latest(guest.id, NOW)).resolves.toMatchObject({ status: 'preparing' });
    await worker.onFailed(job(3), new Error('no disk'));
    await expect(service.latest(guest.id, NOW)).resolves.toMatchObject({ status: 'failed', nextRequestAt: null });

    await service.request(guest.id, later(1000));
    const [again] = (await app.db.select().from(dataExports).where(eq(dataExports.userId, guest.id))).filter((r) => r.status === 'preparing');
    await worker.build(again!.id, later(1000));
    expect(storedFiles.size).toBe(1);
    await app.db.update(users).set({ deletedAt: NOW, email: null }).where(eq(users.id, guest.id));
    expect(await worker.cleanup(later(2000))).toBe(1);
    expect(storedFiles.size).toBe(0);
  });
});
