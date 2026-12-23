import { PAYOUT_JOBS, QUEUES } from '@hongwang/shared';
import { getQueueToken } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createMockDb } from '../../../test/helpers/mock-db';
import { AuthzModule } from '../../authz/ability';
import { ENV } from '../../config/env';
import { DB } from '../../database/database.module';
import { NotificationsService } from '../notifications/notifications.service';
import { EarningsService } from './earnings.service';
import { PayoutLedger } from './payout-ledger.service';
import { PAYOUT_SWEEP_EVERY_MS, PayoutsProcessor } from './payouts.processor';
import { PayoutsModule } from './payouts.module';
import { PayoutsWorkerModule } from './payouts.worker.module';

const queue = { add: jest.fn(), upsertJobScheduler: jest.fn(), client: Promise.resolve({ on: jest.fn() }) };
const infra = [
  { provide: ENV, useValue: { NODE_ENV: 'test', WEB_ORIGIN: 'http://localhost:3000', PAYOUT_ENCRYPTION_KEY: 'k'.repeat(32) } },
  { provide: DB, useValue: createMockDb().db },
  { provide: getQueueToken(QUEUES.payouts), useValue: queue },
  { provide: NotificationsService, useValue: { sendEmail: jest.fn() } },
];

@Global()
@Module({ providers: infra, exports: infra.map((p) => p.provide) })
class FakeInfraModule {}

describe('payouts module wiring', () => {
  it('resolves the HTTP module', async () => {
    const ref = await Test.createTestingModule({ imports: [FakeInfraModule, AuthzModule, PayoutsModule] }).compile();
    expect(ref.get(EarningsService)).toBeInstanceOf(EarningsService);
    await ref.close();
  });

  it('resolves the worker module and registers the sweep on init', async () => {
    const ref = await Test.createTestingModule({ imports: [FakeInfraModule, AuthzModule, PayoutsWorkerModule] }).compile();
    expect(ref.get(PayoutsProcessor)).toBeInstanceOf(PayoutsProcessor);
    expect(ref.get(PayoutLedger)).toBeInstanceOf(PayoutLedger);
    await ref.init();
    expect(queue.upsertJobScheduler).toHaveBeenCalledWith(PAYOUT_JOBS.sweep, { every: PAYOUT_SWEEP_EVERY_MS }, expect.objectContaining({ name: PAYOUT_JOBS.sweep }));
    await ref.close();
  });
});
