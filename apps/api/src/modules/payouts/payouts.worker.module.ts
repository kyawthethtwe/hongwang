import { Module } from '@nestjs/common';
import { PayoutsCoreModule } from './payouts-core.module';
import { PayoutSweepScheduler, PayoutsProcessor } from './payouts.processor';

/** Owner: Payouts module. Consumer for QUEUES.payouts; imported only by src/worker.module.ts. */
@Module({ imports: [PayoutsCoreModule], providers: [PayoutsProcessor, PayoutSweepScheduler] })
export class PayoutsWorkerModule {}
