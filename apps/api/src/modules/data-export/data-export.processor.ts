import { DATA_EXPORT_JOBS, DATA_EXPORT_KEEP_DAYS, QUEUES, type DataExportJob } from '@hongwang/shared';
import { InjectQueue, OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { and, eq, isNotNull, lte, or } from 'drizzle-orm';
import { keepScheduled } from '../../infra/keep-scheduled';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database } from '../../database/database.module';
import { dataExports, users } from '../../database/schema';
import { StorageService } from '../../infra/storage/storage.service';
import { formatBangkokDateTime } from '../bookings/booking-format';
import { NotificationsService } from '../notifications/notifications.service';
import { collectUserData, zipCsvFiles } from './data-export-files';

const BATCH = 200;

/** Consumer for QUEUES.dataExports: makes the ZIP, emails when it's ready, deletes it after 7 days. */
@Processor(QUEUES.dataExports)
export class DataExportProcessor extends WorkerHost {
  private readonly logger = new Logger(DataExportProcessor.name);

  constructor(
    @InjectDb() private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
  ) {
    super();
  }

  async process(job: Job<DataExportJob>): Promise<unknown> {
    if (job.name === DATA_EXPORT_JOBS.cleanup) return this.cleanup();
    return job.name === DATA_EXPORT_JOBS.build ? this.build(job.data.exportId) : null;
  }

  async build(exportId: string, now = new Date()): Promise<boolean> {
    const [row] = await this.db
      .select({ user: users })
      .from(dataExports)
      .innerJoin(users, eq(users.id, dataExports.userId))
      .where(and(eq(dataExports.id, exportId), eq(dataExports.status, 'preparing')))
      .limit(1);
    if (!row || row.user.deletedAt || !row.user.email) return false;

    const zip = zipCsvFiles(await collectUserData(this.db, row.user));
    const fileKey = `exports/${row.user.id}/${exportId}.zip`;
    const expiresAt = new Date(now.getTime() + DATA_EXPORT_KEEP_DAYS * 86_400_000);
    await this.storage.putPrivate(fileKey, zip, 'application/zip');
    await this.db.update(dataExports).set({ status: 'ready', fileKey, size: zip.length, expiresAt }).where(eq(dataExports.id, exportId));
    await this.notifications.sendEmail(
      {
        template: 'data-export-ready',
        to: row.user.email,
        userId: row.user.id,
        data: { firstName: row.user.firstName, until: formatBangkokDateTime(expiresAt), accountUrl: `${this.env.WEB_ORIGIN}/account?section=privacy` },
      },
      { jobId: `data-export-ready-${exportId}` },
    );
    return true;
  }

  /** Deletes files past their 7 days, and any left behind by a deleted account. */
  async cleanup(now = new Date()): Promise<number> {
    const due = await this.db
      .select({ id: dataExports.id, fileKey: dataExports.fileKey })
      .from(dataExports)
      .innerJoin(users, eq(users.id, dataExports.userId))
      .where(and(isNotNull(dataExports.fileKey), or(lte(dataExports.expiresAt, now), isNotNull(users.deletedAt))))
      .limit(BATCH);
    for (const f of due) {
      await this.storage.deletePrivate(f.fileKey!);
      await this.db.update(dataExports).set({ status: 'expired', fileKey: null }).where(eq(dataExports.id, f.id));
    }
    return due.length;
  }

  /** Out of retries: the account page says so and offers to try again. */
  @OnWorkerEvent('failed')
  async onFailed(job: Job<DataExportJob> | undefined, err: Error): Promise<void> {
    if (job?.name !== DATA_EXPORT_JOBS.build || job.attemptsMade < (job.opts.attempts ?? 1)) return;
    this.logger.error(`Data export ${job.data.exportId} failed: ${err.message}`);
    await this.db
      .update(dataExports)
      .set({ status: 'failed' })
      .where(and(eq(dataExports.id, job.data.exportId), eq(dataExports.status, 'preparing')))
      .catch((e: unknown) => this.logger.error(`Data export status not saved: ${String(e)}`));
  }
}

@Injectable()
export class DataExportCleanupScheduler implements OnModuleInit {
  constructor(@InjectQueue(QUEUES.dataExports) private readonly queue: Queue) {}

  async onModuleInit() {
    await keepScheduled(this.queue, () =>
      this.queue.upsertJobScheduler(
        DATA_EXPORT_JOBS.cleanup,
        { every: 3_600_000 },
        { name: DATA_EXPORT_JOBS.cleanup, data: {}, opts: { removeOnComplete: 30, removeOnFail: 100 } },
      ),
    );
  }
}
