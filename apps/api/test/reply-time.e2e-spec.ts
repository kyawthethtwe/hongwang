/** "Usually replies within an hour" against real Postgres: what counts as a wait and as an answer. */
import type { AuthUser } from '../src/common/auth';
import { messages, messageThreads } from '../src/database/schema';
import { hostReplyTime } from '../src/modules/listings/reply-time';
import { createBookingTestApp, type BookingTestApp } from './setup/booking-app';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createListing, createUser } from './setup/fixtures';

const describeDb = process.env[SKIP_ENV] ? describe.skip : describe;
const HOUR = 3_600_000;
const NOW = new Date();
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR);

describeDb('hostReplyTime (real Postgres)', () => {
  let app: BookingTestApp;
  let host: AuthUser;
  let listingId: string;
  let n = 0;

  beforeAll(async () => {
    app = await createBookingTestApp(testDatabaseUrl()!);
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(async () => {
    await truncateAll(app.db);
    host = await createUser(app.db, 'host');
    listingId = (await createListing(app.db, host.id, { instantBook: false })).id;
  });

  /** A new guest's conversation: 'g' is the guest, 'h' the host, with how many hours ago each wrote. */
  async function talk(...lines: ['g' | 'h', number][]) {
    const guest = await createUser(app.db, `guest${(n += 1)}`);
    const last = ago(Math.min(...lines.map(([, h]) => h)));
    const [t] = await app.db.insert(messageThreads).values({ listingId, guestId: guest.id, hostId: host.id, lastMessageAt: last }).returning();
    await app.db.insert(messages).values(
      lines.map(([who, h]) => ({ threadId: t!.id, senderId: who === 'g' ? guest.id : host.id, body: 'Hi', bodyMasked: 'Hi', createdAt: ago(h) })),
    );
    return guest;
  }
  const result = () => hostReplyTime(app.db, host.id, NOW);

  it('needs 3 waits and takes the middle one', async () => {
    await talk(['g', 100], ['h', 99.5]);
    await talk(['g', 100], ['g', 90], ['h', 80]); // 20 hours, from the first message
    expect(await result()).toBeNull();
    await talk(['g', 50], ['h', 49.8]);
    expect(await result()).toBe('hour');
  });

  it('ignores closing messages and fresh ones, but counts a first message left for a day', async () => {
    await talk(['g', 100], ['h', 97], ['g', 96]); // "Thanks!"
    await talk(['g', 100], ['h', 96]);
    await talk(['g', 100], ['h', 95], ['g', 60], ['h', 59.5]);
    await talk(['g', 2]);
    expect(await result()).toBe('few_hours'); // 0.5, 3, 4, 5
    await talk(['g', 30]);
    await talk(['g', 30]);
    await talk(['g', 30]);
    await talk(['g', 30]);
    expect(await result()).toBeNull(); // the middle is now more than a day
  });

  it('forgets conversations older than 90 days', async () => {
    for (let i = 0; i < 3; i += 1) await talk(['g', 91 * 24], ['h', 91 * 24 - 0.5]);
    expect(await result()).toBeNull();
  });

  it('counts approving, declining and offering, but not a request the guest cancelled', async () => {
    const book = async (checkIn: string, checkOut: string) => {
      const guest = await createUser(app.db, `guest${(n += 1)}`);
      return { guest, b: await app.bookings.create(guest, { listingId, checkIn, checkOut, guests: 1, message: 'Hi there' }) };
    };
    const y = NOW.getFullYear() + 1;
    const [a, d, o, c] = [await book(`${y}-03-01`, `${y}-03-03`), await book(`${y}-03-05`, `${y}-03-07`), await book(`${y}-03-10`, `${y}-03-12`), await book(`${y}-03-14`, `${y}-03-16`)];
    await app.bookings.approve(host, a.b.id);
    await app.bookings.reject(host, d.b.id, {});
    await app.bookings.cancel(c.guest, c.b.id, { reason: 'My plans changed' });
    expect(await hostReplyTime(app.db, host.id, new Date())).toBeNull();
    await app.bookings.sendOffer(host, o.b.id, { nightsTotal: 200_000 });
    expect(await hostReplyTime(app.db, host.id, new Date())).toBe('hour');
  });
});
