import { z } from 'zod';
import type { IsoDate } from '../dates';
import {
  DISPUTE_REASONS,
  DISPUTE_STATUSES,
  MAX_DISPUTE_PHOTOS,
  type DisputeDecision,
  type DisputeReason,
  type DisputeSource,
  type DisputeStatus,
} from '../disputes';
import type { Satang } from '../money';
import type { PayoutStatus } from '../payouts';
import type { AdminPersonDto, AdminReportDetailDto } from './admin';
import type { DepositItemDto } from './move-out';
import { IDENTITY_CONTENT_TYPES, MAX_IDENTITY_FILE_BYTES } from './identity';

/**
 * Disputes contract (M4 batch 2, designs B2 and D1). Owner: Disputes module; admins decide in the Admin module.
 * An open dispute holds the host's payout (`on_hold`); the decision refunds the guest and releases the rest.
 *
 *   POST /bookings/:id/dispute/upload-url   DisputeUploadInput   -> UploadTarget (private; PUT the photo, send its key)
 *   POST /bookings/:id/dispute              OpenDisputeInput     -> BookingDto (guest, inside BookingDto.reportWindow)
 *   GET  /admin/disputes                    AdminDisputesQuery   -> AdminDisputeDto[] (open: oldest first; decided: newest)
 *   GET  /admin/disputes/:id                -                    -> AdminDisputeDetailDto
 *   POST /admin/disputes/:id/decide         DecideDisputeInput   -> AdminDisputeDetailDto (guest reports only)
 *   POST /admin/disputes/:id/decide-deposit DecideDepositInput   -> AdminDisputeDetailDto (deposit disputes only)
 *
 * Card chargebacks arrive on the Stripe webhook (charge.dispute.created / charge.dispute.closed) and are decided by Stripe.
 * Deposit disputes are opened from the move-out section (schemas/move-out.ts) and hold no payout.
 * Errors: 409 CONFLICT (window closed, already reported, already decided), 409 INVALID_TRANSITION (a chargeback).
 */

export const disputeUploadInputSchema = z.object({
  contentType: z.enum(IDENTITY_CONTENT_TYPES, 'Use a JPG, PNG or WebP photo'),
  size: z.number().int().positive().max(MAX_IDENTITY_FILE_BYTES, 'Photos can be up to 10 MB'),
});
export type DisputeUploadInput = z.infer<typeof disputeUploadInputSchema>;

export const openDisputeInputSchema = z.object({
  reason: z.enum(DISPUTE_REASONS, 'Choose what went wrong'),
  description: z.string().trim().min(20, 'Tell us a bit more (at least 20 characters)').max(2000),
  photoKeys: z.array(z.string().min(1)).max(MAX_DISPUTE_PHOTOS, `Up to ${MAX_DISPUTE_PHOTOS} photos`).default([]),
});
export type OpenDisputeInput = z.input<typeof openDisputeInputSchema>;

export const adminDisputesQuerySchema = z.object({ status: z.enum(DISPUTE_STATUSES).default('open') });
export type AdminDisputesQuery = z.input<typeof adminDisputesQuerySchema>;

export const decideDisputeInputSchema = z
  .object({
    decision: z.enum(['full', 'partial', 'none'], 'Choose a decision'),
    /** Partial only: how many nights to refund, and whether the cleaning fee comes back too. */
    nights: z.number().int().min(1).optional(),
    cleaning: z.boolean().optional(),
    note: z.string().trim().min(10, 'Explain the decision to both sides').max(1000),
  })
  .refine((d) => d.decision !== 'partial' || d.nights !== undefined, { path: ['nights'], message: 'Choose how many nights to refund' });
export type DecideDisputeInput = z.infer<typeof decideDisputeInputSchema>;

/** What the host keeps of the damage items (0: nothing is taken off). */
export const decideDepositInputSchema = z.object({
  keep: z.number('Enter an amount').int().min(0).multipleOf(100, 'Use whole baht'),
  note: z.string().trim().min(10, 'Explain the decision to both sides').max(1000),
});
export type DecideDepositInput = z.infer<typeof decideDepositInputSchema>;

/** On BookingDto for the guest and host (problem reports and chargebacks). */
export interface BookingDisputeDto {
  id: string;
  /** "DP-1042" */
  ref: string;
  source: DisputeSource;
  status: DisputeStatus;
  reason: DisputeReason | null;
  description: string | null;
  photoCount: number;
  openedAt: string;
  decision: DisputeDecision | null;
  refundAmount: Satang | null;
  /** The admin's note to both sides. */
  note: string | null;
  decidedAt: string | null;
}

export interface AdminDisputeDto {
  id: string;
  ref: string;
  source: DisputeSource;
  status: DisputeStatus;
  reason: DisputeReason | null;
  booking: { id: string; ref: string; checkIn: IsoDate; checkOut: IsoDate; nights: number; listingTitle: string };
  guest: AdminPersonDto;
  host: AdminPersonDto;
  /** The check-in moment (check-in day at the listing's check-in time, Bangkok). */
  checkInAt: string;
  guestPaid: Satang;
  payout: { status: PayoutStatus; amount: Satang } | null;
  openedAt: string;
  decision: DisputeDecision | null;
  refundAmount: Satang | null;
  /** What the host earns after the decision. */
  hostAmount: Satang | null;
  note: string | null;
  decidedAt: string | null;
  decidedBy: AdminPersonDto | null;
  /** Chargebacks: Stripe's dispute id. `disputedAmount`: the charge, or the host's damage items. */
  stripeDisputeId: string | null;
  disputedAmount: Satang | null;
}

export interface AdminDisputeDetailDto extends AdminDisputeDto {
  description: string | null;
  /** Short-lived private links. */
  photos: { url: string }[];
  /** The guest and host conversation about this listing, oldest first. */
  messages: AdminReportDetailDto['messages'];
  /** Deposit disputes: what's left of the deposit and the host's items. */
  deposit: { left: Satang; itemsTotal: Satang; items: DepositItemDto[] } | null;
  /** What the guest paid, to price each decision with disputeRefund and hostPayoutAfterRefund. */
  paid: { nights: number; nightsTotal: Satang; cleaningFee: Satang; serviceFee: Satang; total: Satang; hostPayout: Satang };
}
