import { Module } from '@nestjs/common';
import { DataExportCleanupScheduler, DataExportProcessor } from './data-export.processor';

/** Owner: Auth & Accounts module. Consumer for QUEUES.dataExports; imported only by src/worker.module.ts. */
@Module({ providers: [DataExportProcessor, DataExportCleanupScheduler] })
export class DataExportWorkerModule {}
