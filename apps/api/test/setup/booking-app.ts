import { QUEUES } from '@hongwang/shared';
import { getQueueToken } from '@nestjs/bullmq';
import { Global, Module, type DynamicModule } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import type { Pool } from 'pg';
import { AuthzModule } from '../../src/authz/ability';
import { ENV, envSchema, type Env } from '../../src/config/env';
import { createDatabase, DB, type Database } from '../../src/database/database.module';
import { StorageService } from '../../src/infra/storage/storage.service';
import { BookingsModule } from '../../src/modules/bookings/bookings.module';
import { BookingsService } from '../../src/modules/bookings/bookings.service';
import { Deposits } from '../../src/modules/move-out/deposits.service';
import { MoveOutModule } from '../../src/modules/move-out/move-out.module';
import { MoveOutService } from '../../src/modules/move-out/move-out.service';
import { StayDates } from '../../src/modules/move-out/stay-dates.service';
import { NotificationsService } from '../../src/modules/notifications/notifications.service';
import { PaymentsModule } from '../../src/modules/payments/payments.module';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { Receipts } from '../../src/modules/receipts/receipts.service';
import { ReceiptsModule } from '../../src/modules/receipts/receipts.module';
import { RentPayments } from '../../src/modules/rent/rent-payments.service';
import { RentModule } from '../../src/modules/rent/rent.module';
import { RentService } from '../../src/modules/rent/rent.service';

/** Private files written by the app under test, by key. */
export const storedFiles = new Map<string, Buffer>();

/** Private files: every photo exists unless it ends in 'missing.jpg'; a PDF exists once written. */
const storage = {
  newKey: (prefix: string) => `${prefix}photo.jpg`,
  createPrivateUploadTarget: async (key: string) => ({ uploadUrl: 'http://upload.test', method: 'PUT', headers: {}, key, publicUrl: '' }),
  existsPrivate: async (key: string) => (key.endsWith('.pdf') ? storedFiles.has(key) : !key.endsWith('missing.jpg')),
  putPrivate: async (key: string, body: Buffer) => void storedFiles.set(key, body),
  deletePrivate: async (key: string) => void storedFiles.delete(key),
  privateReadUrl: async (key: string) => `http://files.test/${key}`,
};

/** Real DB; queues, email and storage are mocks so no Redis is needed. */
@Global()
@Module({})
class TestInfraModule {
  static register(values: { env: Env; db: Database; queue: unknown; notifications: unknown }): DynamicModule {
    const providers = [
      { provide: ENV, useValue: values.env },
      { provide: DB, useValue: values.db },
      { provide: getQueueToken(QUEUES.bookingTimeouts), useValue: values.queue },
      { provide: getQueueToken(QUEUES.email), useValue: values.queue },
      { provide: getQueueToken(QUEUES.payouts), useValue: values.queue },
      { provide: NotificationsService, useValue: values.notifications },
      { provide: StorageService, useValue: storage },
    ];
    return { module: TestInfraModule, global: true, providers, exports: providers.map((p) => p.provide) };
  }
}

export interface BookingTestApp {
  moduleRef: TestingModule;
  db: Database;
  pool: Pool;
  bookings: BookingsService;
  payments: PaymentsService;
  rent: RentService;
  rentPayments: RentPayments;
  moveOut: MoveOutService;
  receipts: Receipts;
  /** One run of the worker's rent and move-out job. */
  tick(now: Date): Promise<void>;
  queue: { add: jest.Mock };
  notifications: { sendEmail: jest.Mock };
  close(): Promise<void>;
}

/**
 * The booking, payment, rent, move-out and receipt modules wired to the real test database. The pool is big enough for 50
 * truly concurrent transactions (Postgres' default max_connections is 100).
 * Payments are simulated unless `stripe` is given: then the real Stripe SDK verifies webhook
 * signatures (no network calls as long as the test events carry their charge inline).
 */
export async function createBookingTestApp(
  url: string,
  opts: { stripe?: { secretKey: string; webhookSecret: string } } = {},
): Promise<BookingTestApp> {
  const { pool, db } = createDatabase(url, 60);
  const env = envSchema.parse({
    NODE_ENV: 'test',
    DATABASE_URL: url,
    JWT_ACCESS_SECRET: 'e2e-access-secret-0123456789abcdef0123',
    JWT_REFRESH_SECRET: 'e2e-refresh-secret-0123456789abcdef012',
    STRIPE_SECRET_KEY: opts.stripe?.secretKey ?? '', // '' = simulated payments
    ...(opts.stripe ? { STRIPE_WEBHOOK_SECRET: opts.stripe.webhookSecret } : {}),
  });
  const queue = { add: jest.fn(async () => ({})), upsertJobScheduler: jest.fn(async () => ({})) };
  const notifications = { sendEmail: jest.fn(async () => undefined) };

  const moduleRef = await Test.createTestingModule({
    imports: [TestInfraModule.register({ env, db, queue, notifications }), ThrottlerModule.forRoot([]), AuthzModule, BookingsModule, PaymentsModule, RentModule, MoveOutModule, ReceiptsModule],
  }).compile();
  await moduleRef.init();

  return {
    moduleRef,
    db,
    pool,
    bookings: moduleRef.get(BookingsService),
    payments: moduleRef.get(PaymentsService),
    rent: moduleRef.get(RentService),
    rentPayments: moduleRef.get(RentPayments),
    moveOut: moduleRef.get(MoveOutService),
    receipts: moduleRef.get(Receipts, { strict: false }),
    tick: async (now) => {
      await moduleRef.get(RentPayments).sweep(now);
      await moduleRef.get(StayDates).expireRequests(now);
      await moduleRef.get(Deposits).sweep(now);
    },
    queue,
    notifications,
    close: async () => {
      await moduleRef.close();
      await pool.end();
    },
  };
}
