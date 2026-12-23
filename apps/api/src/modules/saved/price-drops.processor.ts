import { formatTHB, PRICE_DROP_JOBS, PRICE_DROP_MIN_PCT, QUEUES, todayInBangkok } from '@hongwang/shared';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { and, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { keepScheduled } from '../../infra/keep-scheduled';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database } from '../../database/database.module';
import { listings, savedListings, users } from '../../database/schema';
import { NotificationPreferencesService } from '../notifications/notification-preferences.service';
import { NotificationsService } from '../notifications/notifications.service';
import { displayArea } from '../search/search-sql';

/** Consumer for QUEUES.priceDrops: one email a day per guest with every saved room that got 5% cheaper. */
@Processor(QUEUES.priceDrops)
export class PriceDropsProcessor extends WorkerHost {
  private readonly logger = new Logger(PriceDropsProcessor.name);

  constructor(
    @InjectDb() private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly prefs: NotificationPreferencesService,
    private readonly notifications: NotificationsService,
  ) {
    super();
  }

  process(): Promise<number> {
    return this.check();
  }

  /** Returns how many guests were emailed. With the email switched off, the comparison price stays as it is. */
  async check(now = new Date()): Promise<number> {
    const byUser = new Map<string, Awaited<ReturnType<typeof this.drops>>>();
    for (const r of await this.drops()) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);

    let sent = 0;
    for (const [userId, rooms] of byUser) {
      if (!(await this.prefs.isEnabled(userId, 'price_drops', 'email'))) continue;
      const { email, firstName } = rooms[0]!;
      // Emailed before the prices are updated: a retry after a crash reuses the job id instead of sending twice.
      await this.notifications.sendEmail(
        {
          template: 'price-drops',
          to: email!,
          userId,
          data: {
            firstName,
            rooms: rooms.map((r) => ({
              title: r.listing.title,
              area: displayArea(r.listing),
              before: formatTHB(r.before),
              now: formatTHB(r.listing.basePrice),
              url: `${this.env.WEB_ORIGIN}/rooms/${r.listing.id}`,
            })),
            savedUrl: `${this.env.WEB_ORIGIN}/saved`,
          },
        },
        { jobId: `price-drops-${userId}-${todayInBangkok(now)}` },
      );
      for (const r of rooms) {
        await this.db
          .update(savedListings)
          .set({ alertPrice: r.listing.basePrice })
          .where(and(eq(savedListings.userId, userId), eq(savedListings.listingId, r.listing.id)));
      }
      sent += 1;
    }
    if (sent) this.logger.log(`Price drops: emailed ${sent} guests`);
    return sent;
  }

  private drops() {
    return this.db
      .select({
        userId: savedListings.userId,
        before: savedListings.alertPrice,
        email: users.email,
        firstName: users.firstName,
        listing: { id: listings.id, title: listings.title, area: listings.area, subdistrict: listings.subdistrict, district: listings.district, basePrice: listings.basePrice },
      })
      .from(savedListings)
      .innerJoin(listings, eq(listings.id, savedListings.listingId))
      .innerJoin(users, eq(users.id, savedListings.userId))
      .where(
        and(
          eq(listings.status, 'published'),
          isNull(listings.deletedAt),
          isNull(users.deletedAt),
          isNull(users.suspendedAt),
          isNotNull(users.email),
          // The same rule as priceDrop() in @hongwang/shared.
          sql`${listings.basePrice} < ${savedListings.alertPrice}`,
          sql`(${savedListings.alertPrice} - ${listings.basePrice})::bigint * 100 >= ${savedListings.alertPrice}::bigint * ${PRICE_DROP_MIN_PCT}`,
        ),
      )
      .orderBy(savedListings.userId, desc(savedListings.createdAt));
  }
}

/** Runs the check daily at 09:00 Bangkok time (job scheduler; idempotent across restarts). */
@Injectable()
export class PriceDropsScheduler implements OnModuleInit {
  constructor(@InjectQueue(QUEUES.priceDrops) private readonly queue: Queue) {}

  async onModuleInit() {
    await keepScheduled(this.queue, () =>
      this.queue.upsertJobScheduler(
        PRICE_DROP_JOBS.check,
        { pattern: '0 9 * * *', tz: 'Asia/Bangkok' },
        { name: PRICE_DROP_JOBS.check, data: {}, opts: { attempts: 3, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 30, removeOnFail: 100 } },
      ),
    );
  }
}
