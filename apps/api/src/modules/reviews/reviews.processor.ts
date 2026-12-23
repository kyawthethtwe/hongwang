import { QUEUES, REVIEW_JOBS, type ReviewJob, type ReviewRole } from '@hongwang/shared';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { keepScheduled } from '../../infra/keep-scheduled';
import { InjectDb, type Database } from '../../database/database.module';
import { bookings, reviews } from '../../database/schema';
import { lockBooking, publishSubmitted, ReviewEmails } from './reviews-core';

export const REVIEW_SWEEP_EVERY_MS = 10 * 60_000;

/** Consumer for QUEUES.reviews: window emails, publish at close, and the sweep. All idempotent. */
@Processor(QUEUES.reviews, { concurrency: 5 })
export class ReviewsProcessor extends WorkerHost {
  private readonly logger = new Logger(ReviewsProcessor.name);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly emails: ReviewEmails,
  ) {
    super();
  }

  async process(job: Job<Partial<ReviewJob>>): Promise<unknown> {
    const id = job.data.bookingId;
    switch (job.name) {
      case REVIEW_JOBS.opened:
        return id ? this.emails.reminder(id, 'opened', await this.unsubmitted(id)) : null;
      case REVIEW_JOBS.reminder:
        return id ? this.emails.reminder(id, 'closing', await this.unsubmitted(id)) : null;
      case REVIEW_JOBS.close:
        return id ? this.close(id) : 0;
      case REVIEW_JOBS.sweep:
        return this.sweep();
      default:
        return null;
    }
  }

  /** Publishes whatever was submitted once the window is over. */
  async close(bookingId: string, now = new Date()): Promise<number> {
    const published = await this.db.transaction(async (tx) => {
      const b = await lockBooking(tx, bookingId);
      return b ? publishSubmitted(tx, bookingId, now) : [];
    });
    if (published.length) await this.emails.published(bookingId);
    return published.length;
  }

  /** Safety net: submitted reviews whose window closed (midnight after check-out + 14, Bangkok). */
  async sweep(now = new Date()): Promise<number> {
    const due = await this.db
      .selectDistinct({ id: reviews.bookingId })
      .from(reviews)
      .innerJoin(bookings, eq(bookings.id, reviews.bookingId))
      .where(
        and(
          isNotNull(reviews.submittedAt),
          isNull(reviews.publishedAt),
          sql`(${bookings.checkOut} + 15)::timestamp AT TIME ZONE 'Asia/Bangkok' <= ${now}`,
        ),
      )
      .limit(100);
    let n = 0;
    for (const { id } of due) n += await this.close(id, now);
    if (n) this.logger.log(`Review sweep published ${n}`);
    return n;
  }

  private async unsubmitted(bookingId: string): Promise<ReviewRole[]> {
    const rows = await this.db
      .select({ role: reviews.authorRole })
      .from(reviews)
      .where(and(eq(reviews.bookingId, bookingId), isNotNull(reviews.submittedAt)));
    return (['guest', 'host'] as const).filter((r) => !rows.some((x) => x.role === r));
  }
}

/** Registers the review sweep (BullMQ job scheduler; idempotent across restarts). */
@Injectable()
export class ReviewSweepScheduler implements OnModuleInit {
  constructor(@InjectQueue(QUEUES.reviews) private readonly queue: Queue) {}

  async onModuleInit() {
    await keepScheduled(this.queue, () =>
      this.queue.upsertJobScheduler(
        REVIEW_JOBS.sweep,
        { every: REVIEW_SWEEP_EVERY_MS },
        { name: REVIEW_JOBS.sweep, data: {}, opts: { attempts: 1, removeOnComplete: 100, removeOnFail: 500 } },
      ),
    );
  }
}
