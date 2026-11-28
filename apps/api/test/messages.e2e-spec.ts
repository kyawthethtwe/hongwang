/**
 * Inbox against real Postgres (M1); Redis and the queues are mocks.
 *
 *   DATABASE_URL_TEST=postgres://hongwang:hongwang@localhost:5433/hongwang_test pnpm --filter @hongwang/api test:e2e
 */
import { ERROR_CODES } from '@hongwang/shared';
import { HIDDEN } from '@hongwang/shared/mask';
import { eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { AbilityFactory } from '../src/authz/ability';
import type { AuthUser } from '../src/common/auth';
import { envSchema } from '../src/config/env';
import { createDatabase, type Database } from '../src/database/database.module';
import { bookings, messageThreads, users } from '../src/database/schema';
import type { MessageEventsService } from '../src/modules/messages/message-events.service';
import { MessageNotificationsProcessor, NOTIFY_EVERY_MS } from '../src/modules/messages/message-notifications.processor';
import { MessagesService, NOTIFY_DELAY_MS } from '../src/modules/messages/messages.service';
import type { NotificationsService } from '../src/modules/notifications/notifications.service';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createListing, createUser } from './setup/fixtures';

const skipReason = process.env[SKIP_ENV];
const describeDb = skipReason ? describe.skip : describe;

const T0 = new Date('2026-12-01T03:00:00.000Z');
const at = (minutes: number) => new Date(T0.getTime() + minutes * 60_000);

describeDb('Inbox (real Postgres)', () => {
  let db: Database;
  let pool: Pool;
  let service: MessagesService;
  let processor: MessageNotificationsProcessor;
  const events = { publish: jest.fn(async () => undefined) };
  const queue = { add: jest.fn(async () => ({})) };
  const notifications = { sendEmail: jest.fn(async () => undefined) };
  let host: AuthUser;
  let guest: AuthUser;
  let outsider: AuthUser;
  let listingId: string;

  beforeAll(() => {
    ({ db, pool } = createDatabase(testDatabaseUrl()!, 5));
    const env = envSchema.parse({
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrl(),
      WEB_ORIGIN: 'http://localhost:3000',
      JWT_ACCESS_SECRET: 'e2e-access-secret-0123456789abcdef0123',
      JWT_REFRESH_SECRET: 'e2e-refresh-secret-0123456789abcdef012',
    });
    service = new MessagesService(db, new AbilityFactory(), events as unknown as MessageEventsService, queue as never);
    processor = new MessageNotificationsProcessor(db, notifications as unknown as NotificationsService, queue as never, env);
  });

  afterAll(async () => {
    await pool?.end();
  });

  beforeEach(async () => {
    await truncateAll(db);
    jest.clearAllMocks();
    host = await createUser(db, 'host');
    guest = await createUser(db, 'guest');
    outsider = await createUser(db, 'outsider');
    listingId = (await createListing(db, host.id)).id;
  });

  async function addBooking(over: Partial<typeof bookings.$inferInsert> = {}) {
    const [b] = await db
      .insert(bookings)
      .values({
        ref: `BK-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        listingId,
        guestId: guest.id,
        hostId: host.id,
        status: 'payment_hold',
        checkIn: '2027-01-08',
        checkOut: '2027-01-11',
        guests: 2,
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
        ...over,
      })
      .returning();
    return b!;
  }

  it('a guest starts one thread per listing; hosts and unpublished listings are refused', async () => {
    const first = await service.start(guest, { listingId });
    const again = await service.start(guest, { listingId });
    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({ viewerRole: 'guest', other: { id: host.id }, lastMessage: null, contactUnlocked: false });

    await expect(service.start(host, { listingId })).rejects.toMatchObject({ status: 403, code: ERROR_CODES.ownListing });
    const draft = await createListing(db, host.id, { status: 'draft', title: 'Draft' });
    await expect(service.start(guest, { listingId: draft.id })).rejects.toMatchObject({ status: 404 });
  });

  it('either side starts it from a booking; nobody else can read it, admins included', async () => {
    const b = await addBooking({ status: 'requested' });
    const asHost = await service.start(host, { bookingId: b.id });
    expect(asHost).toMatchObject({ viewerRole: 'host', other: { id: guest.id }, booking: { id: b.id, status: 'requested' } });
    expect((await service.start(guest, { bookingId: b.id })).id).toBe(asHost.id);

    await expect(service.start(outsider, { bookingId: b.id })).rejects.toMatchObject({ status: 404 });
    await expect(service.get(outsider, asHost.id)).rejects.toMatchObject({ status: 404 });
    await expect(service.send(outsider, asHost.id, { body: 'hi' })).rejects.toMatchObject({ status: 404 });
    const admin: AuthUser = { ...outsider, role: 'admin' };
    await expect(service.get(admin, asHost.id)).rejects.toMatchObject({ status: 404 });
  });

  it('hides contact details from both sides until a booking for the stay is confirmed', async () => {
    const t = await service.start(guest, { listingId });
    const sent = await service.send(guest, t.id, { body: 'Call me on 081 234 5678 or LINE: daniel.bkk' }, at(0));
    expect(sent).toMatchObject({ mine: true, masked: true, body: `Call me on ${HIDDEN} or LINE: ${HIDDEN}` });

    const hostView = async () => (await service.messages(host, t.id, {})).items[0]!;
    expect(await hostView()).toMatchObject({ mine: false, masked: true });

    const b = await addBooking(); // payment_hold: still hidden
    expect((await hostView()).masked).toBe(true);

    await db.update(bookings).set({ status: 'confirmed', confirmedAt: at(5) }).where(eq(bookings.id, b.id));
    expect(await hostView()).toMatchObject({ masked: false, body: 'Call me on 081 234 5678 or LINE: daniel.bkk' });
    expect(await service.get(host, t.id)).toMatchObject({ contactUnlocked: true, booking: { status: 'confirmed' } });
  });

  it('counts unread per side, marks read, and lists only threads someone wrote in', async () => {
    const t = await service.start(guest, { listingId });
    expect(await service.list(guest)).toEqual([]);
    expect((await service.get(guest, t.id)).id).toBe(t.id);

    await service.send(guest, t.id, { body: 'Hello!' }, at(0));
    await service.send(guest, t.id, { body: 'Is the desk big enough for two monitors?' }, at(1));
    expect(await service.unread(host)).toEqual({ threads: 1 });
    expect(await service.unread(guest)).toEqual({ threads: 0 });
    const [listed] = await service.list(host);
    expect(listed).toMatchObject({ id: t.id, unreadCount: 2, lastMessage: { mine: false, body: 'Is the desk big enough for two monitors?' } });

    events.publish.mockClear();
    await service.markRead(host, t.id, at(2));
    expect(await service.unread(host)).toEqual({ threads: 0 });
    expect(events.publish).toHaveBeenCalledWith([host.id, guest.id], { type: 'read', threadId: t.id });
    expect((await service.get(guest, t.id)).otherLastReadAt).toBe(at(2).toISOString());

    events.publish.mockClear();
    await service.markRead(host, t.id, at(3)); // nothing new: no event
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('pages messages newest first without gaps or repeats', async () => {
    const t = await service.start(guest, { listingId });
    for (let i = 0; i < 5; i++) await service.send(i % 2 ? host : guest, t.id, { body: `message ${i}` }, at(i));
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await service.messages(guest, t.id, { limit: 2, cursor });
      seen.push(...page.items.map((m) => m.body));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual(['message 4', 'message 3', 'message 2', 'message 1', 'message 0']);
  });

  it('tells both sides and queues one delayed email per thread, recipient and window', async () => {
    const t = await service.start(guest, { listingId });
    await service.send(guest, t.id, { body: 'Hi Ploy' }, at(0));
    expect(events.publish).toHaveBeenCalledWith([guest.id, host.id], { type: 'message', threadId: t.id });
    const window = Math.floor(at(0).getTime() / NOTIFY_DELAY_MS);
    expect(queue.add).toHaveBeenCalledWith(
      'notify',
      { threadId: t.id, recipientId: host.id },
      { jobId: `notify-${t.id}-${host.id}-${window}`, delay: NOTIFY_DELAY_MS },
    );
  });

  it('refuses messages to a deleted account, and records a report', async () => {
    const t = await service.start(guest, { listingId });
    await service.report(guest, t.id, { reason: 'Asked me to pay outside Hongwang' }, at(0));
    expect(await service.get(guest, t.id)).toMatchObject({ reported: true });
    expect(await service.get(host, t.id)).toMatchObject({ reported: false });

    await db.update(users).set({ deletedAt: at(1) }).where(eq(users.id, host.id));
    await expect(service.send(guest, t.id, { body: 'Hello?' })).rejects.toMatchObject({ status: 409 });
    expect((await service.get(guest, t.id)).other).toMatchObject({ deleted: true, displayName: 'Deleted user' });
  });

  describe('new-message emails (worker)', () => {
    it('emails unread messages once, with the preview masked until confirmed', async () => {
      const t = await service.start(guest, { listingId });
      await service.send(guest, t.id, { body: 'My number is 081 234 5678' }, at(0));

      await expect(processor.notify({ threadId: t.id, recipientId: host.id }, at(2))).resolves.toBe('sent');
      expect(notifications.sendEmail).toHaveBeenCalledTimes(1);
      expect(notifications.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          template: 'new-message',
          to: 'host-1@e2e.test',
          userId: host.id,
          data: expect.objectContaining({
            senderName: 'Guest',
            preview: `My number is ${HIDDEN}`,
            unreadCount: 1,
            threadUrl: `http://localhost:3000/inbox/${t.id}`,
          }),
        }),
        { jobId: expect.stringMatching(new RegExp(`^new-message-${t.id}-${host.id}-`)) },
      );
      const [row] = await db.select().from(messageThreads).where(eq(messageThreads.id, t.id));
      expect(row!.hostNotifiedAt?.toISOString()).toBe(at(2).toISOString());

      await expect(processor.notify({ threadId: t.id, recipientId: host.id }, at(4))).resolves.toBe('already-notified');
      expect(notifications.sendEmail).toHaveBeenCalledTimes(1);
    });

    it('skips what was read, and waits out the 10-minute window', async () => {
      const t = await service.start(guest, { listingId });
      await service.send(guest, t.id, { body: 'First' }, at(0));
      await service.markRead(host, t.id, at(1));
      await expect(processor.notify({ threadId: t.id, recipientId: host.id }, at(2))).resolves.toBe('read');

      await service.send(guest, t.id, { body: 'Second' }, at(3));
      await expect(processor.notify({ threadId: t.id, recipientId: host.id }, at(5))).resolves.toBe('sent');

      await service.send(guest, t.id, { body: 'Third' }, at(6));
      queue.add.mockClear();
      await expect(processor.notify({ threadId: t.id, recipientId: host.id }, at(8))).resolves.toBe('deferred');
      const due = at(5).getTime() + NOTIFY_EVERY_MS;
      expect(queue.add).toHaveBeenCalledWith(
        'notify',
        { threadId: t.id, recipientId: host.id },
        { jobId: `notify-${t.id}-${host.id}-at-${due}`, delay: due - at(8).getTime() },
      );

      await expect(processor.notify({ threadId: t.id, recipientId: host.id }, at(15))).resolves.toBe('sent');
      expect(notifications.sendEmail).toHaveBeenCalledTimes(2);
      expect(notifications.sendEmail).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ preview: 'Third', unreadCount: 2 }) }),
        expect.anything(),
      );
    });
  });
});
