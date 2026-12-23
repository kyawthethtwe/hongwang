import { z } from 'zod';
import type { IsoDate } from '../dates';
import type { KycStatus } from '../enums';
import type { Satang } from '../money';
import { PAYOUT_STATUSES, THAI_BANK_IDS, type PayoutAccountStatus, type PayoutStatus, type ThaiBankId } from '../payouts';
import type { AdminPersonDto } from './admin';

/**
 * Payouts contract (M4, design C7). Owner: Payouts module (host side) and Admin module (admin side).
 * Admins send bank transfers by hand and record them here; demo bank details only, no real money.
 *
 *   GET  /host/earnings                           -                         -> EarningsDto
 *   GET  /host/earnings/export                    -                         -> text/csv (every payout)
 *   PUT  /host/payout-account                     PayoutAccountInput        -> PayoutAccountDto (status back to pending)
 *   GET  /admin/payouts                           AdminPayoutsQuery         -> AdminPayoutDto[]
 *   GET  /admin/payouts/export                    -                         -> text/csv (released, verified accounts: the bank transfer file)
 *   POST /admin/payouts/:id/mark-paid             MarkPayoutPaidInput       -> AdminPayoutDto
 *   POST /admin/payouts/:id/mark-failed           MarkPayoutFailedInput     -> AdminPayoutDto
 *   POST /admin/payouts/:id/retry                 -                         -> AdminPayoutDto  (failed -> released)
 *   GET  /admin/payout-accounts                   -                         -> AdminPayoutAccountDto[] (to check first)
 *   POST /admin/payout-accounts/:id/verify        -                         -> AdminPayoutAccountDto  (:id is the host's user id)
 *   POST /admin/payout-accounts/:id/reject        RejectPayoutAccountInput  -> AdminPayoutAccountDto
 *
 * The host onboarding step 3 reads the account from GET /host/onboarding (`payoutAccount`).
 * Errors: 409 INVALID_TRANSITION (payout not in the right status), 409 CONFLICT (account not verified).
 */

export const payoutAccountInputSchema = z.object({
  bank: z.enum(THAI_BANK_IDS, 'Choose your bank'),
  accountName: z.string().trim().min(2, 'Enter the name on the account').max(120),
  accountNumber: z
    .string()
    .transform((s) => s.replace(/[\s-]/g, ''))
    .pipe(z.string().regex(/^\d{10,12}$/, 'Enter the 10 to 12 digit account number')),
});
export type PayoutAccountInput = z.input<typeof payoutAccountInputSchema>;

export const adminPayoutsQuerySchema = z.object({ status: z.enum(PAYOUT_STATUSES).default('released') });
export type AdminPayoutsQuery = z.input<typeof adminPayoutsQuerySchema>;

export const markPayoutPaidInputSchema = z.object({
  reference: z.string().trim().min(3, 'Enter the bank’s transfer reference').max(60),
});
export type MarkPayoutPaidInput = z.infer<typeof markPayoutPaidInputSchema>;

export const markPayoutFailedInputSchema = z.object({ reason: z.string().trim().min(3, 'Say what the bank told you').max(300) });
export type MarkPayoutFailedInput = z.infer<typeof markPayoutFailedInputSchema>;

export const rejectPayoutAccountInputSchema = z.object({ reason: z.string().trim().min(3, 'Tell the host what to fix').max(300) });
export type RejectPayoutAccountInput = z.infer<typeof rejectPayoutAccountInputSchema>;

export interface PayoutAccountDto {
  bank: ThaiBankId;
  bankName: string;
  accountName: string;
  /** Last 4 digits; the full number is shown to admins only. */
  last4: string;
  status: PayoutAccountStatus;
  rejectReason: string | null;
  updatedAt: string;
}

export interface HostPayoutDto {
  id: string;
  status: PayoutStatus;
  booking: { id: string; ref: string; checkIn: IsoDate; checkOut: IsoDate; listingTitle: string; guestName: string };
  /** A monthly stay's later month (rent less 5%); null for a stay's own payout. */
  rentMonth: { seq: number; start: IsoDate; end: IsoDate } | null;
  /** Damage kept from a monthly stay's deposit (no host fee). */
  fromDeposit: boolean;
  /** What the stay earns the host (after any partial refund). */
  amount: Satang;
  /** Fees the host owed, taken off at release. */
  deducted: Satang;
  /** What is sent: amount - deducted. */
  net: Satang;
  releaseAt: string;
  releasedAt: string | null;
  paidAt: string | null;
  /** The bank transfer reference, once paid. */
  reference: string | null;
  failureReason: string | null;
}

export interface EarningsDto {
  /** Scheduled, on hold, sending and failed payouts; nextReleaseAt is the soonest scheduled one. */
  upcoming: { amount: Satang; count: number; nextReleaseAt: string | null };
  /** Paid in the current Bangkok month ('YYYY-MM'). */
  paidThisMonth: { month: string; amount: Satang; count: number };
  /** Cancellation fees not yet taken from a payout. */
  feesOwed: Satang;
  account: PayoutAccountDto | null;
  /** Soonest first. */
  upcomingPayouts: HostPayoutDto[];
  /** Newest first, the last 100. */
  paidPayouts: HostPayoutDto[];
}

/** On a host's (or admin's) BookingDto; null for guests and unpaid bookings. */
export interface BookingPayoutDto {
  status: PayoutStatus;
  amount: Satang;
  net: Satang;
  releaseAt: string;
  paidAt: string | null;
}

export interface AdminPayoutDto extends HostPayoutDto {
  host: AdminPersonDto & { email: string | null };
  account: { bankName: string; last4: string; status: PayoutAccountStatus } | null;
}

export interface AdminPayoutAccountDto extends PayoutAccountDto {
  host: AdminPersonDto;
  /** Full account number (admins only). */
  accountNumber: string;
  kycStatus: KycStatus;
  /** Legal name on the host's latest approved ID, to compare with the account name. */
  idLegalName: string | null;
  verifiedBy: AdminPersonDto | null;
  verifiedAt: string | null;
}
