import { z } from 'zod';
import type { IsoDate } from '../dates';
import type { Satang } from '../money';
import { MAX_STAY_MONTHS } from '../monthly';
import { MAX_DEPOSIT_ITEM_PHOTOS, MAX_DEPOSIT_ITEMS, type DepositAnswer, type DepositStatus, type ExtensionStatus } from '../move-out';
import { isoDateSchema } from './common';

/**
 * Moving out of a monthly stay (M5 batch 3, designs E3 and E5). Owner: Bookings & Payments module.
 * The guest, the host and admins can read it; each action belongs to one side.
 *
 *   GET  /bookings/:id/move-out                     -                    -> MoveOutDto
 *   POST /bookings/:id/move-out/notice              GiveNoticeInput      -> MoveOutDto   (guest: leave early, final)
 *   POST /bookings/:id/move-out/longer              StayLongerInput      -> MoveOutDto   (guest: ask for more months)
 *   POST /bookings/:id/move-out/longer/accept       -                    -> MoveOutDto   (host)
 *   POST /bookings/:id/move-out/longer/decline      -                    -> MoveOutDto   (host)
 *   POST /bookings/:id/deposit/upload-url           DisputeUploadInput   -> UploadTarget (host; private, PUT the photo, send its key)
 *   POST /bookings/:id/deposit/items                SendDepositItemsInput -> MoveOutDto  (host: damage items, once)
 *   POST /bookings/:id/deposit/agree                -                    -> MoveOutDto   (guest: settles at once)
 *   POST /bookings/:id/deposit/dispute              DisputeDepositInput  -> MoveOutDto   (guest: our team decides)
 *   POST /admin/disputes/:id/decide-deposit         DecideDepositInput   -> AdminDisputeDetailDto (schemas/disputes.ts)
 *
 * Errors: 409 CONFLICT (too late, already answered, notice already given), 409 DATES_UNAVAILABLE
 * (the extra dates were booked or blocked), 502 REFUND_FAILED, 404 for a nightly booking.
 */

export const giveNoticeInputSchema = z.object({ moveOut: isoDateSchema });
export type GiveNoticeInput = z.infer<typeof giveNoticeInputSchema>;

export const stayLongerInputSchema = z.object({ months: z.number().int().min(1).max(MAX_STAY_MONTHS - 1) });
export type StayLongerInput = z.infer<typeof stayLongerInputSchema>;

export const depositItemInputSchema = z.object({
  label: z.string().trim().min(2, 'Say what it is').max(80),
  /** Whole baht, in satang. */
  amount: z.number('Enter the amount').int().min(100, 'Enter the amount').multipleOf(100, 'Use whole baht'),
  reason: z.string().trim().min(5, 'Say what happened').max(300),
  photoKeys: z.array(z.string().min(1)).min(1, 'Add at least one photo').max(MAX_DEPOSIT_ITEM_PHOTOS, `Up to ${MAX_DEPOSIT_ITEM_PHOTOS} photos`),
});
export type DepositItemInput = z.infer<typeof depositItemInputSchema>;

export const sendDepositItemsInputSchema = z.object({
  items: z.array(depositItemInputSchema).min(1, 'Add an item').max(MAX_DEPOSIT_ITEMS, `Up to ${MAX_DEPOSIT_ITEMS} items`),
});
export type SendDepositItemsInput = z.infer<typeof sendDepositItemsInputSchema>;

export const disputeDepositInputSchema = z.object({
  message: z.string().trim().min(20, 'Tell us a bit more (at least 20 characters)').max(2000),
});
export type DisputeDepositInput = z.infer<typeof disputeDepositInputSchema>;

/** A request to stay longer: the latest one. */
export interface StayExtensionDto {
  id: string;
  status: ExtensionStatus;
  months: number;
  until: IsoDate;
  /** The host's deadline. */
  expiresAt: string;
  createdAt: string;
}

export interface DepositItemDto {
  label: string;
  amount: Satang;
  reason: string;
  /** Short-lived private links. */
  photos: { url: string }[];
}

export interface DepositDto {
  /** Paid at checkout, and what came off it for unpaid rent. */
  held: Satang;
  usedForRent: Satang;
  /** What can still go back, or be taken for damage. */
  left: Satang;
  /** `held` while the stay is on. */
  status: 'held' | DepositStatus;
  /** The host's last day to send items, then the guest's last day to answer. */
  sendBy: IsoDate | null;
  respondBy: IsoDate | null;
  sentAt: string | null;
  items: DepositItemDto[];
  itemsTotal: Satang;
  answer: DepositAnswer | null;
  /** Once settled: what the host keeps and what went back to the guest. */
  kept: Satang | null;
  refunded: Satang | null;
  settledAt: string | null;
  /** Set once the guest asked our team; `note` is the admin's, once decided. */
  dispute: { ref: string; message: string | null; note: string | null } | null;
}

export interface MoveOutDto {
  bookingId: string;
  checkOut: IsoDate;
  /** The guest gave notice to leave early on this day; `checkOut` is the day they picked. */
  noticeGivenOn: IsoDate | null;
  /** Guests: the move-out days they can pick now, or null. */
  leave: { earliest: IsoDate; latest: IsoDate; paidUntil: IsoDate } | null;
  /** Guests: the free lengths they can ask for now, or null. */
  longer: { askBy: IsoDate; options: { months: number; until: IsoDate }[] } | null;
  extension: StayExtensionDto | null;
  /** Null when the stay has no deposit. */
  deposit: DepositDto | null;
}
