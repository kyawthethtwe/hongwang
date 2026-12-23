import { addDays, addMonths, daysBetween, type IsoDate } from './dates';
import type { DisputeDecision } from './disputes';
import type { Satang } from './money';
import { MAX_STAY_MONTHS, MONTHLY_NOTICE_DAYS } from './monthly';
import { RENT_NOTICE_DAYS, rentForDays } from './rent';

/** Moving out of a monthly stay (rules: docs/architecture.md, "Monthly stays"). Day counts are Bangkok calendar days. */

/** Ask to stay longer at least this long before move-out, so the next rent notice is on time. */
export const EXTENSION_ASK_DAYS = RENT_NOTICE_DAYS;
/** The host has this long to answer a request to stay longer. */
export const EXTENSION_ANSWER_TTL_MS = 24 * 60 * 60 * 1000;

export const EXTENSION_STATUSES = ['pending', 'accepted', 'declined', 'expired', 'withdrawn'] as const;
/** `withdrawn`: the stay is ending another way (notice given, unpaid rent, cancelled). */
export type ExtensionStatus = (typeof EXTENSION_STATUSES)[number];

/** After move-out the host has this many days to send damage items. */
export const DEPOSIT_HOST_DAYS = 3;
/** The guest then has this many days to agree or ask our team; no answer means agreed. */
export const DEPOSIT_GUEST_DAYS = 3;
export const MAX_DEPOSIT_ITEMS = 10;
export const MAX_DEPOSIT_ITEM_PHOTOS = 4;

/** open (waiting for the host) -> proposed (waiting for the guest) -> disputed (our team) -> settled. */
export const DEPOSIT_STATUSES = ['open', 'proposed', 'disputed', 'settled'] as const;
export type DepositStatus = (typeof DEPOSIT_STATUSES)[number];

export const DEPOSIT_ANSWERS = ['agreed', 'no_answer', 'disputed'] as const;
export type DepositAnswer = (typeof DEPOSIT_ANSWERS)[number];

/** The days a guest can pick: 30 days ahead, not before a paid month ends, before the current check-out. Null when none fit. */
export function leaveWindow(stay: { checkOut: IsoDate; paidUntil: IsoDate }, today: IsoDate): { earliest: IsoDate; latest: IsoDate } | null {
  const notice = addDays(today, MONTHLY_NOTICE_DAYS);
  const earliest = notice > stay.paidUntil ? notice : stay.paidUntil;
  const latest = addDays(stay.checkOut, -1);
  return earliest <= latest ? { earliest, latest } : null;
}

/** The last month when the guest leaves on `moveOut`: rent for the days stayed only. */
export function lastMonthRent(month: { start: IsoDate; end: IsoDate; amount: Satang }, moveOut: IsoDate) {
  const daysInMonth = daysBetween(month.start, month.end);
  const days = Math.min(Math.max(daysBetween(month.start, moveOut), 0), daysInMonth);
  return { days, daysInMonth, amount: days === daysInMonth ? month.amount : rentForDays(month.amount, month.start, month.end, days) };
}

/** The last day to ask to stay longer. */
export const extensionAskBy = (checkOut: IsoDate): IsoDate => addDays(checkOut, -EXTENSION_ASK_DAYS);

/** Each length a stay can grow by, and its new move-out day: up to the listing's longest stay. */
export function extensionOptions(stay: { moveIn: IsoDate; months: number }, maxMonths: number): { months: number; until: IsoDate }[] {
  const left = Math.max(0, Math.min(maxMonths, MAX_STAY_MONTHS) - stay.months);
  return Array.from({ length: left }, (_, i) => ({ months: i + 1, until: addMonths(stay.moveIn, stay.months + i + 1) }));
}

/** The last day for the host's damage items, and for the guest's answer to them. */
export const depositSendBy = (openedOn: IsoDate): IsoDate => addDays(openedOn, DEPOSIT_HOST_DAYS);
export const depositRespondBy = (sentOn: IsoDate): IsoDate => addDays(sentOn, DEPOSIT_GUEST_DAYS);

export const depositItemsTotal = (items: { amount: Satang }[]): Satang => items.reduce((n, i) => n + i.amount, 0);

/** Splits what's left of the deposit: the host keeps `keep`, the guest gets the rest back. No fee. */
export function splitDeposit(left: Satang, keep: Satang): { kept: Satang; refund: Satang } {
  const kept = Math.min(Math.max(keep, 0), Math.max(left, 0));
  return { kept, refund: Math.max(left, 0) - kept };
}

/** A deposit dispute's decision, from the guest's side: `full` means nothing is taken off. */
export const depositDecision = (asked: Satang, keep: Satang): DisputeDecision => (keep <= 0 ? 'full' : keep >= asked ? 'none' : 'partial');
