import {
  DATA_EXPORT_EVERY_MS,
  DATA_EXPORT_JOBS,
  QUEUES,
  todayInBangkok,
  type DataExportDto,
  type DataExportJob,
  type DataExportLinkDto,
} from '@hongwang/shared';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { desc, eq, sql } from 'drizzle-orm';
import { conflict, notFound } from '../../common/errors';
import { iso } from '../../common/mappers';
import { InjectDb, type Database, type DbOrTx } from '../../database/database.module';
import { dataExports, users } from '../../database/schema';
import { StorageService } from '../../infra/storage/storage.service';

type ExportRow = typeof dataExports.$inferSelect;

export function toDataExportDto(r: ExportRow, now: Date): DataExportDto {
  const status = r.status === 'ready' && r.expiresAt && r.expiresAt <= now ? 'expired' : r.status;
  const next = new Date(r.createdAt.getTime() + DATA_EXPORT_EVERY_MS);
  return {
    status,
    requestedAt: r.createdAt.toISOString(),
    expiresAt: iso(r.expiresAt),
    size: r.size,
    // A failed one doesn't use up the day.
    nextRequestAt: status === 'failed' || next <= now ? null : next.toISOString(),
  };
}

/** Owner: Auth & Accounts module. "Download your data" (design B6): the request and the link; the worker makes the file. */
@Injectable()
export class DataExportsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly storage: StorageService,
    @InjectQueue(QUEUES.dataExports) private readonly queue: Queue<DataExportJob>,
  ) {}

  async latest(userId: string, now = new Date()): Promise<DataExportDto | null> {
    const row = await this.latestRow(this.db, userId);
    return row ? toDataExportDto(row, now) : null;
  }

  async request(userId: string, now = new Date()): Promise<DataExportDto> {
    const row = await this.db.transaction(async (tx) => {
      // Two clicks at once: the second waits here, then sees the first request.
      await tx.execute(sql`select id from ${users} where ${users.id} = ${userId} for update`);
      const last = await this.latestRow(tx, userId);
      if (last && toDataExportDto(last, now).nextRequestAt) throw conflict('You can ask for your data once a day. Try again tomorrow.');
      const [created] = await tx.insert(dataExports).values({ userId, createdAt: now }).returning();
      return created!;
    });
    await this.queue.add(DATA_EXPORT_JOBS.build, { exportId: row.id }, { jobId: `data-export-${row.id}`, attempts: 3 });
    return toDataExportDto(row, now);
  }

  async link(userId: string, now = new Date()): Promise<DataExportLinkDto> {
    const row = await this.latestRow(this.db, userId);
    if (!row?.fileKey || toDataExportDto(row, now).status !== 'ready') throw notFound('File');
    return { url: await this.storage.privateReadUrl(row.fileKey, `hongwang-data-${todayInBangkok(row.createdAt)}.zip`) };
  }

  private async latestRow(db: DbOrTx, userId: string): Promise<ExportRow | undefined> {
    const [row] = await db.select().from(dataExports).where(eq(dataExports.userId, userId)).orderBy(desc(dataExports.createdAt)).limit(1);
    return row;
  }
}
