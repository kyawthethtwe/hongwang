import { Module } from '@nestjs/common';
import { RentCoreModule } from './rent-core.module';
import { RentProcessor, RentSweepScheduler } from './rent.processor';

/** Owner: Bookings & Payments module. Consumer for QUEUES.rent; imported only by src/worker.module.ts. */
@Module({ imports: [RentCoreModule], providers: [RentProcessor, RentSweepScheduler] })
export class RentWorkerModule {}
