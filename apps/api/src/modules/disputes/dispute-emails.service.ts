import { DISPUTE_REASON_LABELS, formatTHB, type EmailJob, type EmailTemplate, type EmailTemplateData } from '@hongwang/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database } from '../../database/database.module';
import { disputes } from '../../database/schema';
import { formatEmailDay } from '../bookings/booking-format';
import { NotificationsService } from '../notifications/notifications.service';
import { isStayPayout } from '../payouts/payouts-core';

type Party = { id: string; firstName: string; email: string | null; deletedAt: Date | null };

/** Owner: Disputes module. Dispute emails; runs after the commit and never throws. */
@Injectable()
export class DisputeEmails {
  private readonly logger = new Logger(DisputeEmails.name);

  constructor(
    @InjectDb() private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly notifications: NotificationsService,
  ) {}

  /** To the host: their payout is on hold, or the guest doesn't agree with the damage items. */
  async opened(disputeId: string): Promise<void> {
    await this.run(disputeId, async (c) => {
      await this.send(
        'dispute-opened',
        c.host,
        {
          firstName: c.host.firstName,
          kind: c.d.source,
          guestName: c.guest.firstName,
          listingTitle: c.listingTitle,
          stay: c.stay,
          reason: c.d.reason ? DISPUTE_REASON_LABELS[c.d.reason] : null,
          amount: c.d.source === 'deposit' ? formatTHB(c.d.disputedAmount ?? 0) : c.payout ? formatTHB(c.payout.amount - c.payout.deducted) : null,
          reservationUrl: this.url(`/host/reservations/${c.bookingId}`),
        },
        `dispute-opened-${disputeId}`,
      );
    });
  }

  /** To both sides (a chargeback: the host only; the guest's bank tells them). Deposits send `deposit-settled`. */
  async decided(disputeId: string): Promise<void> {
    await this.run(disputeId, async (c) => {
      const d = c.d;
      if (!d.decision || d.source === 'deposit') return;
      const base = {
        kind: d.source,
        decision: d.decision,
        listingTitle: c.listingTitle,
        stay: c.stay,
        refund: d.refundAmount ? formatTHB(d.refundAmount) : null,
        hostAmount: d.hostAmount !== null ? formatTHB(d.hostAmount) : null,
        note: d.note,
      };
      if (d.source === 'guest') {
        await this.send(
          'dispute-decided',
          c.guest,
          { ...base, firstName: c.guest.firstName, role: 'guest', otherName: c.host.firstName, url: this.url(`/trips/${c.bookingId}`) },
          `dispute-decided-guest-${disputeId}`,
          d.refundAmount ? { bookingId: c.bookingId, seq: 1 } : undefined,
        );
      }
      await this.send(
        'dispute-decided',
        c.host,
        { ...base, firstName: c.host.firstName, role: 'host', otherName: c.guest.firstName, url: this.url(`/host/reservations/${c.bookingId}`) },
        `dispute-decided-host-${disputeId}`,
      );
    });
  }

  private async run(disputeId: string, fn: (c: Awaited<ReturnType<DisputeEmails['load']>> & object) => Promise<void>) {
    try {
      const c = await this.load(disputeId);
      if (c) await fn(c);
    } catch (err) {
      this.logger.warn({ err, disputeId }, 'Dispute email not queued');
    }
  }

  private async load(disputeId: string) {
    const d = await this.db.query.disputes.findFirst({
      where: eq(disputes.id, disputeId),
      with: { booking: { with: { guest: true, host: true, listing: true, payouts: { where: (p) => isStayPayout(p), limit: 1 } } } },
    });
    if (!d) return null;
    const b = d.booking;
    return {
      d,
      bookingId: b.id,
      guest: b.guest as Party,
      host: b.host as Party,
      listingTitle: b.listing.title,
      payout: b.payouts[0],
      stay: `${formatEmailDay(b.checkIn)} – ${formatEmailDay(b.checkOut)}`,
    };
  }

  private async send<T extends EmailTemplate>(template: T, to: Party, data: EmailTemplateData[T], jobId: string, receipt?: EmailJob['receipt']) {
    if (!to.email || to.deletedAt) return;
    await this.notifications.sendEmail({ template, to: to.email, userId: to.id, data, ...(receipt ? { receipt } : {}) }, { jobId });
  }

  private url(path: string) {
    return `${this.env.WEB_ORIGIN.replace(/\/$/, '')}${path}`;
  }
}
