import { PAYOUT_JOBS, QUEUES, type PayoutJob } from '@hongwang/shared';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { keepScheduled } from '../../infra/keep-scheduled';
import { PayoutLedger } from './payout-ledger.service';

export const PAYOUT_SWEEP_EVERY_MS = 5 * 60_000;

/** Consumer for QUEUES.payouts: delayed releases and the sweep. */
@Processor(QUEUES.payouts)
export class PayoutsProcessor extends WorkerHost {
  constructor(private readonly ledger: PayoutLedger) {
    super();
  }

  async process(job: Job<Partial<PayoutJob>>): Promise<unknown> {
    switch (job.name) {
      case PAYOUT_JOBS.release:
        return job.data.payoutId ? this.ledger.release(job.data.payoutId) : false;
      case PAYOUT_JOBS.sweep:
        return this.ledger.sweep();
      default:
        return false;
    }
  }
}

/** Registers the 5-minute sweep (job scheduler; upsert is idempotent across restarts). */
@Injectable()
export class PayoutSweepScheduler implements OnModuleInit {
  private readonly logger = new Logger(PayoutSweepScheduler.name);

  constructor(@InjectQueue(QUEUES.payouts) private readonly queue: Queue) {}

  async onModuleInit() {
    await keepScheduled(this.queue, () =>
      this.queue.upsertJobScheduler(
        PAYOUT_JOBS.sweep,
        { every: PAYOUT_SWEEP_EVERY_MS },
        { name: PAYOUT_JOBS.sweep, data: {}, opts: { attempts: 1, removeOnComplete: 100, removeOnFail: 500 } },
      ),
    );
    this.logger.log(`Payout sweep scheduled every ${PAYOUT_SWEEP_EVERY_MS / 60_000} min`);
  }
}
