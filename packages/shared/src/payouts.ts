import type { RefundQuote } from './cancellation';
import type { IsoDate } from './dates';
import { roundToBaht, type Satang } from './money';
import { MONTHLY_REFUND_LINES } from './monthly';
import { HOST_FEE_RATE, type PriceQuote } from './pricing';

/**
 * Host payouts (M4): Hongwang keeps its own ledger and admins send bank transfers by hand.
 * Rules shared by the API and the web app.
 */

/** Thai banks hosts can be paid to; `code` is the Bank of Thailand bank code used in transfer files. */
export const THAI_BANKS = [
  { id: 'bbl', code: '002', name: 'Bangkok Bank' },
  { id: 'kbank', code: '004', name: 'Kasikornbank' },
  { id: 'ktb', code: '006', name: 'Krungthai Bank' },
  { id: 'ttb', code: '011', name: 'TMBThanachart Bank' },
  { id: 'scb', code: '014', name: 'Siam Commercial Bank' },
  { id: 'cimb', code: '022', name: 'CIMB Thai' },
  { id: 'uob', code: '024', name: 'UOB Thailand' },
  { id: 'bay', code: '025', name: 'Krungsri (Bank of Ayudhya)' },
  { id: 'gsb', code: '030', name: 'Government Savings Bank' },
  { id: 'baac', code: '034', name: 'BAAC' },
  { id: 'kkp', code: '069', name: 'Kiatnakin Phatra Bank' },
  { id: 'lhb', code: '073', name: 'LH Bank' },
] as const;
export type ThaiBankId = (typeof THAI_BANKS)[number]['id'];
export const THAI_BANK_IDS = THAI_BANKS.map((b) => b.id) as [ThaiBankId, ...ThaiBankId[]];
export const thaiBank = (id: ThaiBankId) => THAI_BANKS.find((b) => b.id === id)!;

/** Demo values the UI offers (portfolio: test mode only, no real money moves). */
export const DEMO_BANK_ACCOUNT = { bank: 'kbank', accountNumber: '123-4-56789-0' } as const satisfies {
  bank: ThaiBankId;
  accountNumber: string;
};

/** Checked by an admin against the host's approved ID before any transfer. */
export const PAYOUT_ACCOUNT_STATUSES = ['pending', 'verified', 'rejected'] as const;
export type PayoutAccountStatus = (typeof PAYOUT_ACCOUNT_STATUSES)[number];

/**
 * scheduled -> released (24 h after check-in) -> paid; on_hold while a dispute is open;
 * failed when the bank sends a transfer back; cancelled when the stay is fully refunded first.
 */
export const PAYOUT_STATUSES = ['scheduled', 'on_hold', 'released', 'paid', 'failed', 'cancelled'] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

/** Host-facing names (released means an admin is about to send it). */
export const PAYOUT_STATUS_LABELS: Record<PayoutStatus, string> = {
  scheduled: 'Scheduled',
  on_hold: 'On hold',
  released: 'Sending',
  paid: 'Paid',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/** Signed ledger lines; a host's balance is their sum. `chargeback`: a lost card dispute after release. */
export const LEDGER_ENTRY_KINDS = ['stay_earning', 'stay_reversal', 'cancellation_fee', 'payout_sent', 'chargeback'] as const;
export type LedgerEntryKind = (typeof LEDGER_ENTRY_KINDS)[number];

export const PAYOUT_RELEASE_DELAY_MS = 24 * 3_600_000;

/** Payouts release 24 hours after check-in time (the listing's "check-in from", Bangkok). */
export function payoutReleaseAt(checkIn: IsoDate, checkInFrom: string): Date {
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(checkInFrom) ? checkInFrom : '14:00';
  return new Date(new Date(`${checkIn}T${time}:00+07:00`).getTime() + PAYOUT_RELEASE_DELAY_MS);
}

type Paid = Pick<PriceQuote, 'nightsTotal' | 'cleaningFee' | 'hostPayout'>;

/**
 * What the host still earns after a refund: the nights (a monthly stay's first month) and cleaning
 * the guest wasn't refunded, less the 5% host fee on what's kept. No refund leaves the payout as it was.
 * A deposit refund never touches the host's share.
 */
export function hostPayoutAfterRefund(paid: Paid, refund: Pick<RefundQuote, 'lines'>): Satang {
  const refunded = (label: string) => refund.lines.find((l) => l.label === label)?.refund ?? 0;
  const nightsRefund = refunded('Nights') + refunded(MONTHLY_REFUND_LINES.firstMonth);
  const cleaningRefund = refunded('Cleaning fee');
  if (nightsRefund === 0 && cleaningRefund === 0) return paid.hostPayout;
  const nights = paid.nightsTotal - nightsRefund;
  return Math.max(0, nights + paid.cleaningFee - cleaningRefund - roundToBaht(nights * HOST_FEE_RATE));
}
