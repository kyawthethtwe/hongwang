import { Module } from '@nestjs/common';
import { PriceDropsProcessor, PriceDropsScheduler } from './price-drops.processor';

/** Owner: Listings & Search module. Consumer for QUEUES.priceDrops; imported only by src/worker.module.ts. */
@Module({ providers: [PriceDropsProcessor, PriceDropsScheduler] })
export class SavedWorkerModule {}
