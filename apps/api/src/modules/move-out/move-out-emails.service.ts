import { depositItemsTotal, formatTHB, rentHostPayout, splitDeposit, type EmailJob, type EmailTemplate, type EmailTemplateData, type IsoDate, type Satang } from '@hongwang/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database } from '../../database/database.module';
import { bookings, depositSettlements, disputes, rentPayments, stayExtensions } from '../../database/schema';
import { formatBangkokDateTime, formatEmailDay, formatEmailPeriod } from '../bookings/booking-format';
import { NotificationsService } from '../notifications/notifications.service';

type Party = { id: string; firstName: string; email: string | null; deletedAt: Date | null };
type BookingInfo = NonNullable<Awaited<ReturnType<MoveOutEmails['load']>>>;

/** Owner: Bookings & Payments module. Sent after the commit with a fixed job id, so a repeat can't send twice. Never throws. */
@Injectable()
export class MoveOutEmails {
  private readonly logger = new Logger(MoveOutEmails.name);

  constructor(
    @InjectDb() private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly notifications: NotificationsService,
  ) {}

  /** To the guest, with a copy to the host. */
  noticeGiven(bookingId: string, n: { oldCheckOut: IsoDate; last: typeof rentPayments.$inferSelect; days: number }) {
    return this.run(bookingId, async (c) => {
      const data = {
        moveOut: formatEmailDay(c.b.checkOut),
        oldMoveOut: formatEmailDay(n.oldCheckOut),
        lastMonth: { period: formatEmailPeriod(n.last.periodStart, n.last.periodEnd), days: n.days, amount: formatTHB(n.last.amount), paid: n.last.status === 'paid' },
        hasDeposit: c.b.deposit > 0,
      };
      await this.send('notice-given', c.guest, { ...c.forGuest, ...data, role: 'guest' }, `notice-given-${bookingId}`);
      await this.send('notice-given', c.host, { ...c.forHost, ...data, role: 'host' }, `notice-given-host-${bookingId}`);
    });
  }

  longerAsked(extensionId: string) {
    return this.withExtension(extensionId, async (c, x) => {
      await this.send(
        'stay-longer-request',
        c.host,
        {
          ...c.forHost,
          months: x.months,
          until: formatEmailDay(x.newCheckOut),
          checkOut: formatEmailDay(c.b.checkOut),
          answerBy: formatBangkokDateTime(x.expiresAt),
          monthlyPayout: formatTHB(rentHostPayout(c.b.monthlyRent ?? 0)),
        },
        `stay-longer-request-${x.id}`,
      );
    });
  }

  /** To the guest: accepted, declined, or no answer in 24 hours. */
  longerAnswered(extensionId: string) {
    return this.withExtension(extensionId, async (c, x) => {
      if (c.b.status !== 'confirmed' || x.status === 'pending' || x.status === 'withdrawn') return;
      await this.send(
        'stay-longer-answer',
        c.guest,
        { ...c.forGuest, answer: x.status, months: x.months, until: formatEmailDay(x.newCheckOut), checkOut: formatEmailDay(c.b.checkOut) },
        `stay-longer-answer-${x.id}`,
      );
    });
  }

  /** To the host on move-out day. */
  depositOpen(settlementId: string, left: Satang) {
    return this.withSettlement(settlementId, (c, s) =>
      this.send('deposit-open', c.host, { ...c.forHost, deposit: formatTHB(left), sendBy: formatEmailDay(s.sendBy) }, `deposit-open-${s.id}`),
    );
  }

  /** To the guest: the host's damage items. */
  itemsSent(settlementId: string) {
    return this.withSettlement(settlementId, async (c, s, left) => {
      await this.send(
        'deposit-items',
        c.guest,
        {
          ...c.forGuest,
          items: s.items.map((i) => ({ label: i.label, amount: formatTHB(i.amount) })),
          deposit: formatTHB(left),
          back: formatTHB(splitDeposit(left, depositItemsTotal(s.items)).refund),
          respondBy: formatEmailDay(s.respondBy ?? s.sendBy),
        },
        `deposit-items-${s.id}`,
      );
    });
  }

  settled(settlementId: string) {
    return this.withSettlement(settlementId, async (c, s) => {
      const reason: EmailTemplateData['deposit-settled']['reason'] =
        s.items.length === 0 ? 'nothing_sent' : s.answer === 'disputed' ? 'decided' : s.answer === 'agreed' ? 'agreed' : 'no_answer';
      const [d] =
        reason === 'decided'
          ? await this.db
              .select({ note: disputes.note })
              .from(disputes)
              .where(and(eq(disputes.bookingId, c.b.id), eq(disputes.source, 'deposit')))
              .orderBy(desc(disputes.createdAt))
              .limit(1)
          : [];
      const data = {
        reason,
        deposit: formatTHB((s.kept ?? 0) + (s.refunded ?? 0)),
        kept: s.kept ? formatTHB(s.kept) : null,
        back: s.refunded ? formatTHB(s.refunded) : null,
        note: d?.note ?? null,
      };
      await this.send('deposit-settled', c.guest, { ...c.forGuest, ...data, role: 'guest' }, `deposit-settled-${s.id}`, s.refunded ? { bookingId: c.b.id, seq: 1 } : undefined);
      await this.send('deposit-settled', c.host, { ...c.forHost, ...data, role: 'host' }, `deposit-settled-host-${s.id}`);
    });
  }

  // ---------------------------------------------------------------- helpers

  private async withExtension(id: string, fn: (c: BookingInfo, x: typeof stayExtensions.$inferSelect) => Promise<void>) {
    const [x] = await this.db.select().from(stayExtensions).where(eq(stayExtensions.id, id)).limit(1);
    if (x) await this.run(x.bookingId, (c) => fn(c, x));
  }

  /** `left`: the deposit less what unpaid rent took. */
  private async withSettlement(id: string, fn: (c: BookingInfo, s: typeof depositSettlements.$inferSelect, left: Satang) => Promise<void>) {
    const [s] = await this.db.select().from(depositSettlements).where(eq(depositSettlements.id, id)).limit(1);
    if (s) await this.run(s.bookingId, (c) => fn(c, s, c.left));
  }

  private async load(bookingId: string) {
    const b = await this.db.query.bookings.findFirst({
      where: eq(bookings.id, bookingId),
      with: { listing: true, guest: true, host: true, rentPayments: true },
    });
    if (!b) return null;
    const url = (path: string) => new URL(path, this.env.WEB_ORIGIN).toString();
    const base = (me: Party, other: Party, path: string) => ({ firstName: me.firstName, otherName: other.firstName, listingTitle: b.listing.title, url: url(path) });
    return {
      b,
      guest: b.guest as Party,
      host: b.host as Party,
      left: b.deposit - b.rentPayments.reduce((n, r) => n + r.depositUsed, 0),
      forGuest: base(b.guest, b.host, `/trips/${b.id}`),
      forHost: base(b.host, b.guest, `/host/reservations/${b.id}`),
    };
  }

  private async send<T extends EmailTemplate>(template: T, to: Party, data: EmailJob<T>['data'], jobId: string, receipt?: EmailJob['receipt']) {
    if (!to.email || to.deletedAt) return;
    await this.notifications.sendEmail({ template, to: to.email, data, userId: to.id, ...(receipt ? { receipt } : {}) }, { jobId });
  }

  private async run(bookingId: string, fn: (c: BookingInfo) => Promise<void>): Promise<void> {
    try {
      const c = await this.load(bookingId);
      if (c) await fn(c);
    } catch (err) {
      this.logger.error({ err, bookingId }, 'Could not queue move-out email');
    }
  }
}
