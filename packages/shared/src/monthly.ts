import type { RefundQuote } from './cancellation';
import { addDays, addMonths, daysBetween, type IsoDate } from './dates';
import { roundToBaht, type Satang } from './money';
import { HOST_CANCELLATION_FEE_RATE, HOST_FEE_RATE } from './pricing';

/**
 * Monthly stays (M5, docs/implementation-plan.md "M5 rules"). Rent by the calendar month from the
 * move-in day, a deposit Hongwang holds, and electricity and water at the host's locked rates.
 * No guest service fee; the host fee is 5% of the rent only.
 */

export const STAY_TYPES = ['nightly', 'monthly'] as const;
export type StayType = (typeof STAY_TYPES)[number];

/** The host picks no deposit, 1 or 2 months' rent. */
export const MONTHLY_DEPOSIT_MONTHS = [0, 1, 2] as const;
export type MonthlyDepositMonths = (typeof MONTHLY_DEPOSIT_MONTHS)[number];

export const MIN_STAY_MONTHS = 1;
export const MAX_STAY_MONTHS = 12;
/** Lowest monthly rent the editor accepts (฿3,000). */
export const MIN_MONTHLY_PRICE: Satang = 300_000;
/** Highest unit rates the editor accepts: ฿30 per kWh, ฿200 per m³. */
export const MAX_ELECTRICITY_RATE: Satang = 3_000;
export const MAX_WATER_RATE: Satang = 20_000;
/** Above this many satang per kWh (฿9) the editor warns: most Bangkok buildings charge ฿6–9. */
export const HIGH_ELECTRICITY_RATE: Satang = 900;

/** Leaving early, and a guest's free cancellation before move-in, need this much notice. */
export const MONTHLY_NOTICE_DAYS = 30;
/** Once the host accepts, the guest has this long to pay the first month and the deposit. */
export const MONTHLY_PAY_TTL_MS = 24 * 60 * 60 * 1000;
/** The host reads the meters this many days before each new month of the stay. */
export const METER_READ_DAYS_BEFORE = 7;
/** A typical month for one person in a 1-bed, for the estimate shown before booking. */
export const TYPICAL_MONTH_USE = { kwh: 220, m3: 6 } as const;

/** What a listing offers monthly guests (money in satang; rates per kWh and per m³). */
export interface MonthlyTerms {
  price: Satang;
  depositMonths: MonthlyDepositMonths;
  minMonths: number;
  maxMonths: number;
  electricityRate: Satang;
  waterRate: Satang;
}

/** One month of the stay. Month 1 is paid at checkout; each later one is billed `issueOn` and due `dueOn`. */
export interface MonthlyPeriod {
  seq: number;
  start: IsoDate;
  end: IsoDate;
  issueOn: IsoDate;
  dueOn: IsoDate;
}

export interface MonthlyQuote {
  months: number;
  moveIn: IsoDate;
  moveOut: IsoDate;
  rent: Satang;
  deposit: Satang;
  depositMonths: MonthlyDepositMonths;
  /** Paid when the host accepts: the first month and the deposit. */
  firstPayment: Satang;
  hostFee: Satang;
  /** The host's share of each month's rent: rent - hostFee (utilities pass through in full). */
  hostPayout: Satang;
  electricityRate: Satang;
  waterRate: Satang;
  /** Electricity and water for a typical month (TYPICAL_MONTH_USE), as an estimate. */
  typicalUtilities: Satang;
  periods: MonthlyPeriod[];
  currency: 'THB';
}

/** Move-out day of a stay of `months` from `moveIn`. */
export const moveOutDate = (moveIn: IsoDate, months: number): IsoDate => addMonths(moveIn, months);

/** The months of a stay, counted from the move-in day so a Jan 31 move-in keeps its 31st. */
export function monthlyPeriods(moveIn: IsoDate, months: number): MonthlyPeriod[] {
  return Array.from({ length: months }, (_, i) => {
    const start = addMonths(moveIn, i);
    return {
      seq: i + 1,
      start,
      end: addMonths(moveIn, i + 1),
      issueOn: i === 0 ? start : addDays(start, -METER_READ_DAYS_BEFORE),
      dueOn: start,
    };
  });
}

export const monthlyHostFee = (rent: Satang): Satang => roundToBaht(rent * HOST_FEE_RATE);

export function quoteMonthlyStay(terms: MonthlyTerms, moveIn: IsoDate, months: number): MonthlyQuote {
  const rent = terms.price;
  const deposit = rent * terms.depositMonths;
  const hostFee = monthlyHostFee(rent);
  return {
    months,
    moveIn,
    moveOut: moveOutDate(moveIn, months),
    rent,
    deposit,
    depositMonths: terms.depositMonths,
    firstPayment: rent + deposit,
    hostFee,
    hostPayout: rent - hostFee,
    electricityRate: terms.electricityRate,
    waterRate: terms.waterRate,
    typicalUtilities: TYPICAL_MONTH_USE.kwh * terms.electricityRate + TYPICAL_MONTH_USE.m3 * terms.waterRate,
    periods: monthlyPeriods(moveIn, months),
    currency: 'THB',
  };
}

/** Refund lines of a monthly booking. `hostPayoutAfterRefund` reads FIRST_MONTH like 'Nights'. */
export const MONTHLY_REFUND_LINES = { firstMonth: 'First month', deposit: 'Deposit' } as const;

/** Last day a guest can cancel a monthly stay for everything back: 30 days before move-in. */
export const monthlyFreeCancellationUntil = (moveIn: IsoDate): IsoDate => addDays(moveIn, -MONTHLY_NOTICE_DAYS);

export interface MonthlyPaid {
  rent: Satang;
  deposit: Satang;
  hostPayout: Satang;
}

/**
 * Guest cancels a paid monthly stay before move-in: everything back until 30 days before, then
 * the deposit only (the first month stays with the host). From move-in, leaving early applies instead.
 */
export function monthlyGuestRefund(moveIn: IsoDate, today: IsoDate, paid: MonthlyPaid): RefundQuote {
  const until = monthlyFreeCancellationUntil(moveIn);
  const full = daysBetween(today, moveIn) >= MONTHLY_NOTICE_DAYS;
  const rentBack = full ? paid.rent : 0;
  return {
    kind: full ? 'full' : paid.deposit > 0 ? 'partial' : 'none',
    refundTotal: rentBack + paid.deposit,
    lines: [
      { label: MONTHLY_REFUND_LINES.firstMonth, paid: paid.rent, refund: rentBack },
      { label: MONTHLY_REFUND_LINES.deposit, paid: paid.deposit, refund: paid.deposit },
    ],
    freeCancellationUntil: until,
    hostPenalty: 0,
  };
}

/** Host (or admin) cancels a paid monthly stay: the guest gets everything back; a host pays 10% of their share. */
export function monthlyHostRefund(moveIn: IsoDate, paid: MonthlyPaid): RefundQuote {
  return {
    kind: 'full',
    refundTotal: paid.rent + paid.deposit,
    lines: [
      { label: MONTHLY_REFUND_LINES.firstMonth, paid: paid.rent, refund: paid.rent },
      { label: MONTHLY_REFUND_LINES.deposit, paid: paid.deposit, refund: paid.deposit },
    ],
    freeCancellationUntil: monthlyFreeCancellationUntil(moveIn),
    hostPenalty: roundToBaht(paid.hostPayout * HOST_CANCELLATION_FEE_RATE),
  };
}
