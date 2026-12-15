import { cardLabel, formatTHB, rentEndsOn, rentHostPayout, rentPayBy, type EmailJob, type EmailTemplate } from '@hongwang/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { ENV, type Env } from '../../config/env';
import { InjectDb, type Database } from '../../database/database.module';
import { rentPayments, users } from '../../database/schema';
import { formatEmailDay } from '../bookings/booking-format';
import { NotificationsService } from '../notifications/notifications.service';

type Party = { id: string; firstName: string; email: string | null };

const shortDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
/** '2027-02-15', '2027-03-15' -> 'Feb 15 – Mar 15' */
const period = (start: string, end: string) => `${shortDay.format(new Date(`${start}T00:00:00Z`))} – ${shortDay.format(new Date(`${end}T00:00:00Z`))}`;

/**
 * Owner: Bookings & Payments module. The rent emails (EmailTemplateData in @hongwang/shared).
 * Each has a fixed job id per month, so a sweep that runs twice can't send it twice. Never throws.
 */
@Injectable()
export class RentEmails {
  private readonly logger = new Logger(RentEmails.name);

  constructor(
    @InjectDb() private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
    private readonly notifications: NotificationsService,
  ) {}

  notice(rentPaymentId: string) {
    return this.run(rentPaymentId, async (c) => {
      const card = c.b.rentAutopay && c.b.rentCardPm && c.b.rentCardLast4 ? cardLabel({ brand: c.b.rentCardBrand ?? '', last4: c.b.rentCardLast4 }) : null;
      await this.send('rent-notice', c.guest, { ...c.base(c.guest), hostName: c.host.firstName, dueOn: formatEmailDay(c.r.dueOn), card, payUrl: c.payUrl }, `rent-notice-${c.r.id}`);
    });
  }

  paid(rentPaymentId: string) {
    return this.run(rentPaymentId, async (c) => {
      const paidWith = c.r.method === 'promptpay' ? 'PromptPay' : c.r.last4 ? cardLabel({ brand: c.b.rentCardBrand ?? '', last4: c.r.last4 }) : 'card';
      await this.send('rent-paid', c.guest, { ...c.base(c.guest), paidWith, autopaid: c.r.autopaid, tripUrl: this.url(`/trips/${c.b.id}`) }, `rent-paid-${c.r.id}`);
    });
  }

  demand(rentPaymentId: string) {
    return this.run(rentPaymentId, async (c) => {
      const common = { declined: !!c.r.declinedAt, payBy: formatEmailDay(rentPayBy(c.r.dueOn)), endsOn: formatEmailDay(rentEndsOn(c.r.dueOn)) };
      await this.send('rent-demand', c.guest, { ...c.base(c.guest), ...common, role: 'guest', otherName: c.host.firstName, url: c.payUrl }, `rent-demand-${c.r.id}`);
      await this.send(
        'rent-demand',
        c.host,
        { ...c.base(c.host), ...common, role: 'host', otherName: c.guest.firstName, url: this.url(`/host/reservations/${c.b.id}`) },
        `rent-demand-host-${c.r.id}`,
      );
    });
  }

  reminder(rentPaymentId: string) {
    return this.run(rentPaymentId, (c) =>
      this.send(
        'rent-reminder',
        c.guest,
        { ...c.base(c.guest), payBy: formatEmailDay(rentPayBy(c.r.dueOn)), endsOn: formatEmailDay(rentEndsOn(c.r.dueOn)), payUrl: c.payUrl },
        `rent-reminder-${c.r.id}`,
      ),
    );
  }

  /** The stay ended for unpaid rent: the guest, the host and every admin. */
  ended(rentPaymentId: string) {
    return this.run(rentPaymentId, async (c) => {
      const admins = await this.db.select({ id: users.id, firstName: users.firstName, email: users.email }).from(users).where(eq(users.role, 'admin'));
      const fromDeposit = c.r.depositUsed;
      const common = {
        guestName: c.guest.firstName,
        hostName: c.host.firstName,
        endsOn: formatEmailDay(c.b.terminatedOn ?? rentEndsOn(c.r.dueOn)),
        daysStayed: c.r.daysStayed ?? 0,
        fromDeposit: formatTHB(fromDeposit),
        stillOwed: c.r.stillOwed ? formatTHB(c.r.stillOwed) : null,
        hostAmount: formatTHB(rentHostPayout(fromDeposit)),
      };
      await this.send('stay-ended-unpaid', c.guest, { ...c.base(c.guest), ...common, role: 'guest', url: this.url(`/trips/${c.b.id}`) }, `stay-ended-${c.r.id}`);
      await this.send(
        'stay-ended-unpaid',
        c.host,
        { ...c.base(c.host), ...common, role: 'host', url: this.url(`/host/reservations/${c.b.id}`) },
        `stay-ended-host-${c.r.id}`,
      );
      for (const a of admins) {
        await this.send('stay-ended-unpaid', a, { ...c.base(a), ...common, role: 'admin', url: this.url('/admin/payouts') }, `stay-ended-admin-${c.r.id}-${a.id}`);
      }
    });
  }

  private url(path: string) {
    return new URL(path, this.env.WEB_ORIGIN).toString();
  }

  private async send<T extends EmailTemplate>(template: T, to: Party, data: EmailJob<T>['data'], jobId: string) {
    if (!to.email) return;
    await this.notifications.sendEmail({ template, to: to.email, data, userId: to.id }, { jobId });
  }

  private async run(rentPaymentId: string, fn: (c: RentEmailContext) => Promise<void>): Promise<void> {
    try {
      const r = await this.db.query.rentPayments.findFirst({
        where: eq(rentPayments.id, rentPaymentId),
        with: { booking: { with: { listing: true, guest: true, host: true } } },
      });
      if (!r) return;
      const b = r.booking;
      await fn({
        r,
        b,
        guest: b.guest,
        host: b.host,
        payUrl: this.url(`/trips/${b.id}/rent/${r.seq}`),
        base: (me) => ({ firstName: me.firstName, listingTitle: b.listing.title, period: period(r.periodStart, r.periodEnd), amount: formatTHB(r.amount) }),
      });
    } catch (err) {
      this.logger.error({ err, rentPaymentId }, 'Could not queue rent email');
    }
  }
}

type RentRow = NonNullable<Awaited<ReturnType<Database['query']['rentPayments']['findFirst']>>>;
interface RentEmailContext {
  r: RentRow;
  b: { id: string; rentAutopay: boolean; rentCardPm: string | null; rentCardBrand: string | null; rentCardLast4: string | null; terminatedOn: string | null };
  guest: Party;
  host: Party;
  payUrl: string;
  base: (me: Party) => { firstName: string; listingTitle: string; period: string; amount: string };
}
