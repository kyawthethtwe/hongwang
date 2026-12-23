import { addDays, daysBetween, type IsoDate } from './dates';
import { roundToBaht, type Satang } from './money';
import { HOST_FEE_RATE } from './pricing';

/**
 * Monthly rent (M5 batch 2, docs/implementation-plan.md "M5 rules"). Day 0 is the day a month
 * starts and its rent is due; month 1 is paid at checkout.
 */

export const RENT_PAYMENT_STATUSES = ['due', 'paid', 'late', 'terminated', 'void'] as const;
export type RentPaymentStatus = (typeof RENT_PAYMENT_STATUSES)[number];

/** The rent notice goes out this many days before a month starts. */
export const RENT_NOTICE_DAYS = 7;
/** After the demand notice the guest has this many days to pay; on that day the stay ends. */
export const RENT_GRACE_DAYS = 7;
/** One reminder, with the same deadline, on this day after the due day. */
export const RENT_REMINDER_DAY = 5;

export const rentNoticeOn = (dueOn: IsoDate): IsoDate => addDays(dueOn, -RENT_NOTICE_DAYS);
export const rentReminderOn = (dueOn: IsoDate): IsoDate => addDays(dueOn, RENT_REMINDER_DAY);
/** The stay ends on this day if the rent is still unpaid; a last month cut short ends on its own last day. */
export function rentEndsOn(dueOn: IsoDate, periodEnd: IsoDate): IsoDate {
  const day = addDays(dueOn, RENT_GRACE_DAYS);
  return periodEnd < day ? periodEnd : day;
}
/** The last day to pay late rent. */
export const rentPayBy = (dueOn: IsoDate, periodEnd: IsoDate): IsoDate => addDays(rentEndsOn(dueOn, periodEnd), -1);

export const RENT_STEPS = ['notice', 'charge', 'demand', 'reminder', 'terminate'] as const;
export type RentStep = (typeof RENT_STEPS)[number];

/** What the rent sweep knows about one month. */
export interface RentMonthState {
  seq: number;
  dueOn: IsoDate;
  periodEnd: IsoDate;
  status: RentPaymentStatus;
  noticeSent: boolean;
  /** Autopay is on and a card is saved. */
  autopay: boolean;
  chargeTried: boolean;
  /** The autopay charge was declined. */
  chargeFailed: boolean;
  reminderSent: boolean;
}

/**
 * The next step for one month on `today` (Bangkok), or null. The notice only goes out before the due
 * day; a last month cut shorter than 7 days comes off the deposit on move-out day if unpaid.
 */
export function nextRentStep(m: RentMonthState, today: IsoDate): RentStep | null {
  if (m.seq < 2) return null;
  const endsOn = rentEndsOn(m.dueOn, m.periodEnd);
  const short = endsOn < addDays(m.dueOn, RENT_GRACE_DAYS);
  if (m.status === 'due') {
    if (today < m.dueOn) return !m.noticeSent && today >= rentNoticeOn(m.dueOn) ? 'notice' : null;
    if (m.autopay && !m.chargeTried) return 'charge';
    if (short && today >= endsOn) return 'terminate';
    return today > m.dueOn || m.chargeFailed ? 'demand' : null;
  }
  if (m.status === 'late') {
    if (today >= endsOn) return 'terminate';
    if (!short && !m.reminderSent && today >= rentReminderOn(m.dueOn)) return 'reminder';
  }
  return null;
}

/** Rent for `days` of a month [start, end): rent × days ÷ days in that month, to the baht. */
export function rentForDays(rent: Satang, start: IsoDate, end: IsoDate, days: number): Satang {
  const length = daysBetween(start, end);
  return roundToBaht((rent * Math.min(Math.max(days, 0), length)) / length);
}

/** The host's share of rent: less the 5% host fee. */
export const rentHostPayout = (rent: Satang): Satang => rent - roundToBaht(rent * HOST_FEE_RATE);

export interface RentTermination {
  endsOn: IsoDate;
  daysStayed: number;
  /** Rent for the days stayed in the unpaid month. */
  rentOwed: Satang;
  /** Taken from the deposit (what's left of it). */
  fromDeposit: Satang;
  /** Not covered by the deposit: owed to the host, admins follow up. */
  stillOwed: Satang;
  /** The host's payout from the deposit: fromDeposit less 5%. */
  hostPayout: Satang;
}

/** Unpaid rent ends the stay on `endsOn`: the days stayed in that month come off the deposit. */
export function rentTermination(
  month: { start: IsoDate; end: IsoDate; amount: Satang },
  endsOn: IsoDate,
  depositLeft: Satang,
): RentTermination {
  const daysStayed = Math.max(0, daysBetween(month.start, endsOn));
  const rentOwed = rentForDays(month.amount, month.start, month.end, daysStayed);
  const fromDeposit = Math.min(rentOwed, Math.max(0, depositLeft));
  return { endsOn, daysStayed, rentOwed, fromDeposit, stillOwed: rentOwed - fromDeposit, hostPayout: rentHostPayout(fromDeposit) };
}

/** A month's payout releases on its due day (00:00 Bangkok), or when it's paid if that's later. */
export function rentPayoutReleaseAt(dueOn: IsoDate, paidAt: Date): Date {
  const due = new Date(`${dueOn}T00:00:00+07:00`);
  return paidAt > due ? paidAt : due;
}
