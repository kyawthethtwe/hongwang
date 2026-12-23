import type { RefundQuote } from './cancellation';
import type { IsoDate } from './dates';
import { roundToBaht, type Satang } from './money';
import { payoutReleaseAt } from './payouts';
import type { PriceQuote } from './pricing';

/**
 * Disputes (M4 batch 2): a guest's problem report or a card chargeback holds the host's payout.
 * A deposit dispute (M5 batch 3) is about what a monthly host takes off the deposit.
 */

export const DISPUTE_REASONS = ['not_working', 'not_as_described', 'cleanliness', 'access', 'safety', 'other'] as const;
export type DisputeReason = (typeof DISPUTE_REASONS)[number];

export const DISPUTE_REASON_LABELS: Record<DisputeReason, string> = {
  not_working: 'Something doesn’t work',
  not_as_described: 'Not as described',
  cleanliness: 'It isn’t clean',
  access: 'I couldn’t get in',
  safety: 'Safety concern',
  other: 'Something else',
};

/** `chargeback`: the guest's bank disputed the card payment (Stripe `charge.dispute.*`). */
export const DISPUTE_SOURCES = ['guest', 'chargeback', 'deposit'] as const;
export type DisputeSource = (typeof DISPUTE_SOURCES)[number];

export const DISPUTE_STATUSES = ['open', 'decided'] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

/** A lost chargeback is recorded as `full`, a won one as `none`. */
export const DISPUTE_DECISIONS = ['full', 'partial', 'none'] as const;
export type DisputeDecision = (typeof DISPUTE_DECISIONS)[number];

export const MAX_DISPUTE_PHOTOS = 4;

/** "DP-1042" */
export const disputeRef = (n: number) => `DP-${n}`;

/** Guests can report from the check-in day until the payout releases (24 h after check-in time). */
export function disputeWindow(checkIn: IsoDate, checkInFrom: string): { opensAt: Date; closesAt: Date } {
  return { opensAt: new Date(`${checkIn}T00:00:00+07:00`), closesAt: payoutReleaseAt(checkIn, checkInFrom) };
}

export type DisputeOutcome = { decision: 'full' } | { decision: 'none' } | { decision: 'partial'; nights: number; cleaning: boolean };

type Paid = Pick<PriceQuote, 'nights' | 'nightsTotal' | 'cleaningFee' | 'serviceFee' | 'total'>;

/** What a decision refunds, as cancellation-style lines; the service fee only comes back in full. */
export function disputeRefund(paid: Paid, o: DisputeOutcome): Pick<RefundQuote, 'kind' | 'refundTotal' | 'lines'> {
  const lines = (nights: Satang, cleaning: Satang, service: Satang) => [
    { label: 'Nights', paid: paid.nightsTotal, refund: nights },
    { label: 'Cleaning fee', paid: paid.cleaningFee, refund: cleaning },
    { label: 'Service fee', paid: paid.serviceFee, refund: service },
  ];
  if (o.decision === 'full') {
    return { kind: 'full', refundTotal: paid.total, lines: lines(paid.nightsTotal, paid.cleaningFee, paid.serviceFee) };
  }
  if (o.decision === 'none') return { kind: 'none', refundTotal: 0, lines: lines(0, 0, 0) };
  const n = Math.min(Math.max(1, o.nights), paid.nights);
  const nights = n === paid.nights ? paid.nightsTotal : roundToBaht((paid.nightsTotal * n) / paid.nights);
  const cleaning = o.cleaning ? paid.cleaningFee : 0;
  return { kind: 'partial', refundTotal: nights + cleaning, lines: lines(nights, cleaning, 0) };
}
