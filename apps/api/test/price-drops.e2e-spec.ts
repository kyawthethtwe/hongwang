/** Price-drop alerts against real Postgres: which saved rooms count, one email a day, and the new comparison price. */
import { and, eq } from 'drizzle-orm';
import type { Pool } from 'pg';
import { AbilityFactory } from '../src/authz/ability';
import type { AuthUser } from '../src/common/auth';
import { envSchema } from '../src/config/env';
import { createDatabase, type Database } from '../src/database/database.module';
import { listings, savedListings, users } from '../src/database/schema';
import { NotificationPreferencesService } from '../src/modules/notifications/notification-preferences.service';
import type { NotificationsService } from '../src/modules/notifications/notifications.service';
import { PriceDropsProcessor } from '../src/modules/saved/price-drops.processor';
import { SavedService } from '../src/modules/saved/saved.service';
import { SKIP_ENV, testDatabaseUrl, truncateAll } from './setup/database';
import { createListing, createUser } from './setup/fixtures';

const describeDb = process.env[SKIP_ENV] ? describe.skip : describe;
const NOW = new Date('2026-12-20T02:00:00Z');

describeDb('Price-drop alerts (real Postgres)', () => {
  let db: Database;
  let pool: Pool;
  let saved: SavedService;
  let prefs: NotificationPreferencesService;
  let worker: PriceDropsProcessor;
  let host: AuthUser;
  let guest: AuthUser;
  const sendEmail = jest.fn();

  beforeAll(() => {
    ({ db, pool } = createDatabase(testDatabaseUrl()!, 5));
    const env = envSchema.parse({
      NODE_ENV: 'test',
      DATABASE_URL: testDatabaseUrl(),
      JWT_ACCESS_SECRET: 'e2e-access-secret-0123456789abcdef0123',
      JWT_REFRESH_SECRET: 'e2e-refresh-secret-0123456789abcdef012',
    });
    saved = new SavedService(db, new AbilityFactory());
    prefs = new NotificationPreferencesService(db);
    worker = new PriceDropsProcessor(db, env, prefs, { sendEmail } as unknown as NotificationsService);
  });
  afterAll(async () => {
    await pool?.end();
  });
  beforeEach(async () => {
    await truncateAll(db);
    sendEmail.mockReset();
    host = await createUser(db, 'host');
    guest = await createUser(db, 'guest');
  });

  /** A saved room at ฿1,200 a night. */
  async function savedRoom(title: string) {
    const l = await createListing(db, host.id, { title });
    await saved.save(guest, l.id);
    return l.id;
  }
  const price = (id: string, basePrice: number) => db.update(listings).set({ basePrice }).where(eq(listings.id, id));
  const comparison = async (id: string) =>
    (await db.select().from(savedListings).where(and(eq(savedListings.userId, guest.id), eq(savedListings.listingId, id))))[0]!;

  it('sends one email with every room that got 5% cheaper, then compares with the new price', async () => {
    const [a, b, c] = [await savedRoom('Loft'), await savedRoom('Studio'), await savedRoom('Suite')];
    await price(a, 108_000);
    await price(b, 114_000); // exactly 5%
    await price(c, 115_000); // 4.2%
    expect(await worker.check(NOW)).toBe(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [job, opts] = sendEmail.mock.calls[0]!;
    expect(job).toMatchObject({ template: 'price-drops', userId: guest.id });
    expect(job.data.rooms.map((r: { title: string; before: string; now: string }) => [r.title, r.before, r.now])).toEqual([
      ['Studio', '฿1,200', '฿1,140'],
      ['Loft', '฿1,200', '฿1,080'],
    ]);
    expect(opts.jobId).toBe(`price-drops-${guest.id}-2026-12-20`);

    expect(await worker.check(NOW)).toBe(0);
    expect(await comparison(a)).toMatchObject({ savedPrice: 120_000, alertPrice: 108_000 });

    // Up and back down again is not a drop.
    await price(a, 150_000);
    await worker.check(NOW);
    await price(a, 108_000);
    expect(await worker.check(NOW)).toBe(0);

    const list = await saved.list(guest, {});
    expect(Object.fromEntries(list.map((l) => [l.title, l.priceDrop]))).toEqual({ Loft: 12_000, Studio: 6_000, Suite: null });
  });

  it('skips paused rooms, suspended guests and guests who switched it off', async () => {
    const id = await savedRoom('Loft');
    await price(id, 100_000);

    await db.update(listings).set({ status: 'paused' }).where(eq(listings.id, id));
    expect(await worker.check(NOW)).toBe(0);
    await db.update(listings).set({ status: 'published' }).where(eq(listings.id, id));

    await db.update(users).set({ suspendedAt: NOW }).where(eq(users.id, guest.id));
    expect(await worker.check(NOW)).toBe(0);
    await db.update(users).set({ suspendedAt: null }).where(eq(users.id, guest.id));

    await prefs.update(guest.id, { changes: [{ event: 'price_drops', channel: 'email', enabled: false }] });
    expect(await worker.check(NOW)).toBe(0);
    expect((await comparison(id)).alertPrice).toBe(120_000);

    await prefs.update(guest.id, { changes: [{ event: 'price_drops', channel: 'email', enabled: true }] });
    expect(await worker.check(NOW)).toBe(1);
  });
});
