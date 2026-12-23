import { QUEUES, REVIEW_JOBS, REVIEW_REMINDER_DAYS_BEFORE, reviewClosesAt, todayInBangkok, type ReviewJob } from '@hongwang/shared';
import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { and, eq, lt, lte } from 'drizzle-orm';
import { InjectDb, type Database } from '../../database/database.module';
import { bookings } from '../../database/schema';
import { RefundsService } from '../payments/refunds.service';
import { BookingEmails } from './booking-emails.service';
import { applyTransition } from './booking-transitions';

const SWEEP_BATCH = 500;

export interface SweepResult {
  holdsExpired: number;
  requestsExpired: number;
  staysCompleted: number;
}

/**
 * Owner: Bookings & Payments module. The system's timeouts (worker side). Every method is
 * idempotent: it is a conditional update guarded by the deadline, so a delayed job, a retry and
 * the sweep can all run for the same booking and only the first does anything.
 */
@Injectable()
export class BookingLifecycleService {
  private readonly logger = new Logger(BookingLifecycleService.name);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly emails: BookingEmails,
    private readonly refunds: RefundsService,
    @InjectQueue(QUEUES.reviews) private readonly reviewQueue: Queue<ReviewJob>,
  ) {}

  /** payment_hold -> expired once hold_expires_at has passed. */
  async expireHold(bookingId: string, now = new Date()): Promise<boolean> {
    const row = await applyTransition(this.db, {
      booking: { id: bookingId, status: 'payment_hold' },
      transition: 'expire',
      actor: 'system',
      set: { expiredAt: now },
      where: lte(bookings.holdExpiresAt, now),
      note: 'Payment hold ran out',
    });
    if (!row) return false;
    await this.refunds.cancelPending(bookingId);
    await this.emails.expired(bookingId, 'hold');
    return true;
  }

  /** requested -> expired once request_expires_at has passed: the host didn't answer, or the guest didn't take the offer. */
  async expireRequest(bookingId: string, now = new Date()): Promise<boolean> {
    const row = await applyTransition(this.db, {
      booking: { id: bookingId, status: 'requested' },
      transition: 'expire',
      actor: 'system',
      set: { expiredAt: now },
      where: lte(bookings.requestExpiresAt, now),
      note: 'No answer in time',
    });
    if (!row) return false;
    await this.emails.expired(bookingId, row.offerSentAt ? 'offer' : 'request');
    return true;
  }

  /** confirmed -> completed once check_out < today (Bangkok). */
  async completeStay(bookingId: string, now = new Date()): Promise<boolean> {
    const row = await applyTransition(this.db, {
      booking: { id: bookingId, status: 'confirmed' },
      transition: 'complete',
      actor: 'system',
      set: { completedAt: now },
      where: lt(bookings.checkOut, todayInBangkok(now)),
    });
    if (row) await this.scheduleReviews(bookingId, row.checkOut, now);
    return !!row;
  }

  /** Opens the review window: ask now, remind 3 days before the close, publish at the close. */
  private async scheduleReviews(bookingId: string, checkOut: string, now: Date) {
    const job = (name: string, at: number) =>
      this.reviewQueue.add(name, { bookingId }, { jobId: `${name}-${bookingId}`, delay: Math.max(0, at - now.getTime()) });
    try {
      const closesAt = reviewClosesAt(checkOut).getTime();
      const reminderAt = closesAt - REVIEW_REMINDER_DAYS_BEFORE * 86_400_000;
      await job(REVIEW_JOBS.opened, now.getTime());
      if (reminderAt > now.getTime()) await job(REVIEW_JOBS.reminder, reminderAt);
      await job(REVIEW_JOBS.close, closesAt);
    } catch (err) {
      // The review sweep still publishes on time; only the emails would be missed.
      this.logger.error({ err, bookingId }, 'Review jobs not scheduled');
    }
  }

  /** Safety net for missed delayed jobs (Redis restarts, enqueue failures). Runs every minute. */
  async sweep(now = new Date()): Promise<SweepResult> {
    const ids = async (where: ReturnType<typeof and>) =>
      (await this.db.select({ id: bookings.id }).from(bookings).where(where).limit(SWEEP_BATCH)).map((r) => r.id);

    const holds = await ids(and(eq(bookings.status, 'payment_hold'), lte(bookings.holdExpiresAt, now)));
    const requests = await ids(and(eq(bookings.status, 'requested'), lte(bookings.requestExpiresAt, now)));
    const stays = await ids(and(eq(bookings.status, 'confirmed'), lt(bookings.checkOut, todayInBangkok(now))));

    const result: SweepResult = { holdsExpired: 0, requestsExpired: 0, staysCompleted: 0 };
    for (const id of holds) if (await this.safely(id, () => this.expireHold(id, now))) result.holdsExpired++;
    for (const id of requests) if (await this.safely(id, () => this.expireRequest(id, now))) result.requestsExpired++;
    for (const id of stays) if (await this.safely(id, () => this.completeStay(id, now))) result.staysCompleted++;
    if (result.holdsExpired || result.requestsExpired || result.staysCompleted) {
      this.logger.log(result, 'Booking sweep');
    }
    return result;
  }

  private async safely(bookingId: string, fn: () => Promise<boolean>) {
    try {
      return await fn();
    } catch (err) {
      this.logger.error({ err, bookingId }, 'Booking sweep step failed');
      return false;
    }
  }
}
