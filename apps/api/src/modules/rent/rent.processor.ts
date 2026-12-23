import { QUEUES, RENT_JOBS } from '@hongwang/shared';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { keepScheduled } from '../../infra/keep-scheduled';
import { Deposits } from '../move-out/deposits.service';
import { StayDates } from '../move-out/stay-dates.service';
import { RentPayments } from './rent-payments.service';

export const RENT_SWEEP_EVERY_MS = 5 * 60_000;

/** Consumer for QUEUES.rent: each month's next step, then the move-out deadlines (which need the rent settled first). */
@Processor(QUEUES.rent)
export class RentProcessor extends WorkerHost {
  constructor(
    private readonly rent: RentPayments,
    private readonly stayDates: StayDates,
    private readonly deposits: Deposits,
  ) {
    super();
  }

  async process(job: Job): Promise<unknown> {
    if (job.name !== RENT_JOBS.sweep) return false;
    const now = new Date();
    const rentSteps = await this.rent.sweep(now);
    const requestsExpired = await this.stayDates.expireRequests(now);
    return { rentSteps, requestsExpired, ...(await this.deposits.sweep(now)) };
  }
}

/** Registers the 5-minute rent sweep (job scheduler; upsert is idempotent across restarts). */
@Injectable()
export class RentSweepScheduler implements OnModuleInit {
  private readonly logger = new Logger(RentSweepScheduler.name);

  constructor(@InjectQueue(QUEUES.rent) private readonly queue: Queue) {}

  async onModuleInit() {
    await keepScheduled(this.queue, () =>
      this.queue.upsertJobScheduler(
        RENT_JOBS.sweep,
        { every: RENT_SWEEP_EVERY_MS },
        { name: RENT_JOBS.sweep, data: {}, opts: { attempts: 1, removeOnComplete: 100, removeOnFail: 500 } },
      ),
    );
    this.logger.log(`Rent sweep scheduled every ${RENT_SWEEP_EVERY_MS / 60_000} min`);
  }
}
