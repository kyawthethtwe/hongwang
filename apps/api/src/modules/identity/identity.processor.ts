import { IDENTITY_JOBS, IDENTITY_RETENTION_DAYS, QUEUES } from '@hongwang/shared';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { and, eq, inArray, isNotNull, isNull, lt, ne, or } from 'drizzle-orm';
import { keepScheduled } from '../../infra/keep-scheduled';
import { InjectDb, type Database } from '../../database/database.module';
import { kycSubmissions, users } from '../../database/schema';
import { StorageService } from '../../infra/storage/storage.service';

const BATCH = 200;

/** Consumer for QUEUES.identity: deletes ID photos 90 days after the decision (at once for deleted accounts). */
@Processor(QUEUES.identity)
export class IdentityProcessor extends WorkerHost {
  private readonly logger = new Logger(IdentityProcessor.name);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly storage: StorageService,
  ) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    return job.name === IDENTITY_JOBS.retention ? this.deleteExpiredFiles() : null;
  }

  async deleteExpiredFiles(now = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - IDENTITY_RETENTION_DAYS * 86_400_000);
    const due = await this.db
      .select({ id: kycSubmissions.id, front: kycSubmissions.frontKey, back: kycSubmissions.backKey, selfie: kycSubmissions.selfieKey })
      .from(kycSubmissions)
      .innerJoin(users, eq(users.id, kycSubmissions.userId))
      .where(
        and(
          isNull(kycSubmissions.filesDeletedAt),
          or(and(ne(kycSubmissions.status, 'pending'), lt(kycSubmissions.reviewedAt, cutoff)), isNotNull(users.deletedAt)),
        ),
      )
      .limit(BATCH);
    const done: string[] = [];
    for (const s of due) {
      try {
        for (const key of [s.front, s.back, s.selfie]) if (key) await this.storage.deletePrivate(key);
        done.push(s.id);
      } catch (err) {
        this.logger.warn(`ID files for ${s.id} not deleted: ${String(err)}`);
      }
    }
    if (done.length) {
      await this.db.update(kycSubmissions).set({ filesDeletedAt: now }).where(inArray(kycSubmissions.id, done));
      this.logger.log(`Deleted ID files of ${done.length} identity checks`);
    }
    return done.length;
  }
}

/** Runs the retention job daily at 03:00 Bangkok time (job scheduler; idempotent across restarts). */
@Injectable()
export class IdentityRetentionScheduler implements OnModuleInit {
  constructor(@InjectQueue(QUEUES.identity) private readonly queue: Queue) {}

  async onModuleInit() {
    await keepScheduled(this.queue, () =>
      this.queue.upsertJobScheduler(
        IDENTITY_JOBS.retention,
        { pattern: '0 3 * * *', tz: 'Asia/Bangkok' },
        { name: IDENTITY_JOBS.retention, data: {}, opts: { attempts: 3, backoff: { type: 'exponential', delay: 60_000 }, removeOnComplete: 30, removeOnFail: 100 } },
      ),
    );
  }
}
