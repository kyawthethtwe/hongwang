/**
 * Admin console against real Postgres (M3); emails are mocks.
 *
 *   DATABASE_URL_TEST=postgres://hongwang:hongwang@localhost:5433/hongwang_test pnpm --filter @hongwang/api test:e2e
 */
import { eq, sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { AbilityFactory } from '../src/authz/ability';
import type { AuthUser } from '../src/common/auth';
import { envSchema } from '../src/config/env';
import { createDatabase, type Database } from '../src/database/database.module';
import { adminAuditLog, bookings, listings, messages, messageThreads, users } from '../src/database/schema';
import { AdminAuditService } from '../src/modules/admin/admin-audit.service';
import { AdminListingsService } from '../src/modules/admin/admin-listings.service';
import { AdminReportsService } from '../src/modules/admin/admin-reports.service';
import { AdminUsersService } from '../src/modules/admin/admin-users.service';
import type { ListingsService } from '../src/modules/listings/listings.service';
import type { NotificationsService } from '../src/modules/notifications/notifications.service';
import { SessionsService } from '../src/modules/users/sessions.service';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createListing, createUser } from './setup/fixtures';

const skipReason = process.env[SKIP_ENV];
const describeDb = skipReason ? describe.skip : describe;

describeDb('Admin console (real Postgres)', () => {
  let db: Database;
  let pool: Pool;
  let sessions: SessionsService;
  let moderation: AdminListingsService;
  let people: AdminUsersService;
  let reports: AdminReportsService;
  let audit: AdminAuditService;
  const listingsService = { sendPublishedEmail: jest.fn(async () => undefined) };
  const notifications = { sendEmail: jest.fn(async () => undefined) };
  let admin: AuthUser;
  let host: AuthUser;
  let guest: AuthUser;

  beforeAll(() => {
    ({ db, pool } = createDatabase(testDatabaseUrl()!, 5));
    const env = envSchema.parse({
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrl(),
      WEB_ORIGIN: 'http://localhost:3000',
      JWT_ACCESS_SECRET: 'e2e-access-secret-0123456789abcdef0123',
      JWT_REFRESH_SECRET: 'e2e-refresh-secret-0123456789abcdef012',
    });
    const abilities = new AbilityFactory();
    sessions = new SessionsService(db, env);
    moderation = new AdminListingsService(db, abilities, listingsService as unknown as ListingsService, notifications as unknown as NotificationsService, env);
    people = new AdminUsersService(db, abilities, sessions);
    reports = new AdminReportsService(db, abilities);
    audit = new AdminAuditService(db, abilities);
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    await truncateAll(db);
    jest.clearAllMocks();
    admin = { ...(await createUser(db, 'admin')), role: 'admin' };
    await db.update(users).set({ role: 'admin' }).where(eq(users.id, admin.id));
    host = await createUser(db, 'host');
    guest = await createUser(db, 'guest');
  });

  const auditActions = async () => (await db.select({ a: adminAuditLog.action }).from(adminAuditLog)).map((r) => r.a);

  it('is for admins only', async () => {
    await expect(moderation.queue(host)).rejects.toMatchObject({ status: 403 });
    await expect(people.search(host)).rejects.toMatchObject({ status: 403 });
    await expect(reports.list(host)).rejects.toMatchObject({ status: 403 });
    await expect(audit.list(host, {})).rejects.toMatchObject({ status: 403 });
    await expect(audit.summary(guest)).rejects.toMatchObject({ status: 403 });
  });

  it('flags contact details, blocks unverified hosts, and publishes with an audit row', async () => {
    const l = await createListing(db, host.id, {
      status: 'in_review',
      title: 'Rooftop room',
      description: 'Breezy room. Add me on LINE @ploy.rooftop for a discount.',
      submittedAt: new Date(),
    });
    const [queued] = await moderation.queue(admin);
    expect(queued).toMatchObject({ id: l.id, contactFlags: 1, resubmitted: false, host: { kycStatus: 'none' } });

    const detail = await moderation.detail(admin, l.id);
    const flag = detail.contactFlags[0]!;
    expect(detail.description.slice(flag.start, flag.end)).toBe('@ploy.rooftop');
    expect(detail.checks).toEqual(expect.arrayContaining([{ tone: 'bad', label: 'Contact details in the description' }, { tone: 'warn', label: 'Host identity not verified yet' }]));
    expect(detail.blockedReason).toMatch(/identity is verified/);
    await expect(moderation.publish(admin, l.id)).rejects.toMatchObject({ status: 409 });

    await db.update(users).set({ kycStatus: 'verified' }).where(eq(users.id, host.id));
    const published = await moderation.publish(admin, l.id);
    expect(published).toMatchObject({ status: 'published', blockedReason: 'This listing isn’t waiting for review', previous: { title: 'Rooftop room' } });
    expect(listingsService.sendPublishedEmail).toHaveBeenCalledTimes(1);
    expect(await auditActions()).toEqual(['listing.publish']);
    await expect(moderation.publish(admin, l.id)).rejects.toMatchObject({ status: 409 });
  });

  it('requests changes: the note, the snapshot to compare, an email and an audit row', async () => {
    const l = await createListing(db, host.id, { status: 'in_review', description: 'First version.' });
    await moderation.requestChanges(admin, l.id, { message: 'Add a bathroom photo.' });
    const [row] = await db.select().from(listings).where(eq(listings.id, l.id));
    expect(row).toMatchObject({ status: 'rejected', reviewNote: 'Add a bathroom photo.', reviewSnapshot: { description: 'First version.' } });
    expect(notifications.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ template: 'listing-changes-requested', data: expect.objectContaining({ message: 'Add a bathroom photo.' }) }),
    );
    expect(await auditActions()).toEqual(['listing.request_changes']);

    // The host resubmits: the admin sees what changed since.
    await db.update(listings).set({ status: 'in_review', description: 'Second version, with a bathroom photo.' }).where(eq(listings.id, l.id));
    expect((await moderation.queue(admin))[0]).toMatchObject({ resubmitted: true });
    expect(await moderation.detail(admin, l.id)).toMatchObject({ reviewNote: 'Add a bathroom photo.', previous: { description: 'First version.' } });
  });

  it('suspends at once: sessions end, live listings pause, admins are off limits', async () => {
    const live = await createListing(db, host.id);
    const { sessionId } = await sessions.create(host.id, { userAgent: 'jest', ip: '127.0.0.1' });
    expect(await sessions.findActive(sessionId, host.id)).not.toBeNull();

    const suspended = await people.suspend(admin, host.id, { reason: '3 chargebacks' });
    expect(suspended).toMatchObject({ status: 'suspended', suspendedReason: '3 chargebacks', roles: ['guest', 'host'] });
    expect(await sessions.findActive(sessionId, host.id)).toBeNull();
    expect((await db.select({ s: listings.status }).from(listings).where(eq(listings.id, live.id)))[0]!.s).toBe('paused');
    const [entry] = await db.select().from(adminAuditLog);
    expect(entry).toMatchObject({ action: 'user.suspend', targetLabel: 'Host N.', note: '3 chargebacks', after: { pausedListings: [{ id: live.id }] } });

    await expect(people.suspend(admin, host.id, { reason: 'again' })).rejects.toMatchObject({ status: 409 });
    expect((await people.unsuspend(admin, host.id)).status).toBe('active');
    await expect(people.suspend(admin, admin.id, { reason: 'me' })).rejects.toMatchObject({ status: 403 });
    expect(await auditActions()).toEqual(expect.arrayContaining(['user.suspend', 'user.unsuspend']));
  });

  it('finds people by name, email or booking ref', async () => {
    const l = await createListing(db, host.id);
    await db.insert(bookings).values({
      ref: 'BK-FIND01',
      listingId: l.id,
      guestId: guest.id,
      hostId: host.id,
      status: 'completed',
      checkIn: '2026-11-01',
      checkOut: '2026-11-03',
      guests: 1,
      nights: 2,
      nightlyPrices: [],
      nightsSubtotal: 240000,
      nightsTotal: 240000,
      cleaningFee: 30000,
      serviceFee: 27000,
      total: 297000,
      hostFee: 7200,
      hostPayout: 262800,
      cancellationPolicy: 'moderate',
      instant: true,
    });
    const ids = async (q: string) => (await people.search(admin, q)).map((u) => u.id).sort();
    expect(await ids('guest no1')).toEqual([guest.id]);
    expect(await ids('host-1@e2e')).toEqual([host.id]);
    expect(await ids('bk-find01')).toEqual([guest.id, host.id].sort());
    expect(await ids('100%_')).toEqual([]);
    const detail = await people.detail(admin, guest.id);
    expect(detail.bookings).toEqual([expect.objectContaining({ ref: 'BK-FIND01', role: 'guest' })]);
  });

  it('shows reported conversations with the original text, open first, and resolves them once', async () => {
    const l = await createListing(db, host.id);
    const [t] = await db
      .insert(messageThreads)
      .values({ listingId: l.id, guestId: guest.id, hostId: host.id, reportedAt: new Date(), reportedById: guest.id, reportReason: 'Asked to pay outside' })
      .returning();
    await db.insert(messages).values({ threadId: t!.id, senderId: host.id, body: 'LINE me: krit.bkk', bodyMasked: 'LINE me: [hidden]', hasMaskedContact: true });

    expect(await reports.list(admin)).toEqual([expect.objectContaining({ threadId: t!.id, reason: 'Asked to pay outside', resolvedAt: null })]);
    expect((await reports.detail(admin, t!.id)).messages).toEqual([expect.objectContaining({ sender: 'host', body: 'LINE me: krit.bkk', hadContact: true })]);
    expect((await audit.summary(admin)).openReports).toBe(1);

    const resolved = await reports.resolve(admin, t!.id, { note: 'Warned the host' });
    expect(resolved).toMatchObject({ resolution: 'Warned the host', resolvedBy: { id: admin.id } });
    await expect(reports.resolve(admin, t!.id, { note: 'again' })).rejects.toMatchObject({ status: 409 });
    expect((await audit.summary(admin)).openReports).toBe(0);
  });

  it('keeps the audit log append-only and lists it newest first', async () => {
    const l = await createListing(db, host.id, { status: 'in_review' });
    await moderation.requestChanges(admin, l.id, { message: 'One' });
    await db.update(listings).set({ status: 'in_review' }).where(eq(listings.id, l.id));
    await moderation.requestChanges(admin, l.id, { message: 'Two' });

    const refused = { cause: expect.objectContaining({ message: 'admin_audit_log is append-only' }) };
    await expect(db.execute(sql`UPDATE admin_audit_log SET note = 'edited'`)).rejects.toMatchObject(refused);
    await expect(db.execute(sql`DELETE FROM admin_audit_log`)).rejects.toMatchObject(refused);

    const first = await audit.list(admin, { limit: 1 });
    const second = await audit.list(admin, { limit: 1, cursor: first.nextCursor! });
    expect([...first.items, ...second.items].map((e) => e.note)).toEqual(['Two', 'One']);
    expect(first.items[0]).toMatchObject({ admin: { id: admin.id }, targetType: 'listing', targetLabel: l.title });
  });
});
