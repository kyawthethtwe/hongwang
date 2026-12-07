import { Module } from '@nestjs/common';
import { IdentityProcessor, IdentityRetentionScheduler } from './identity.processor';

/** Owner: Identity module. Consumer for QUEUES.identity; imported only by src/worker.module.ts. */
@Module({ providers: [IdentityProcessor, IdentityRetentionScheduler] })
export class IdentityWorkerModule {}
