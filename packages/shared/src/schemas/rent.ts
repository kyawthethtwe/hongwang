import { z } from 'zod';
import type { IsoDate } from '../dates';
import { CHECKOUT_PAYMENT_METHODS, type PaymentMethod } from '../enums';
import type { Satang } from '../money';
import type { PayoutStatus } from '../payouts';
import type { RentPaymentStatus } from '../rent';

/**
 * Monthly rent contract (M5 batch 2). Owner: Bookings & Payments module.
 * The guest, the host and admins can read a monthly booking's rent; only the guest pays it.
 *
 *   GET   /bookings/:id/rent                  -                -> RentScheduleDto
 *   PATCH /bookings/:id/rent/autopay          RentAutopayInput -> RentScheduleDto  (guest)
 *   POST  /bookings/:id/rent/:seq/intent      RentIntentInput  -> RentIntentDto    (guest)
 *   POST  /bookings/:id/rent/:seq/simulate    -                -> RentScheduleDto  (dev only, as /payments/:id/simulate)
 *
 * Month 1 is the checkout payment. A later month is paid by the saved card on its due day
 * (autopay) or from the pay link, by card or PromptPay; a card paid here is saved for autopay.
 * Only the earliest unpaid month can be paid (`payableSeq`). A month is marked paid only by the
 * webhook (or simulate). Errors: 409 RENT_NOT_PAYABLE (paid, ended, or not the next month),
 * 409 PAYMENT_PROCESSING, 404 for a nightly booking.
 */

export const rentParamsSchema = z.object({ id: z.uuid(), seq: z.coerce.number().int().min(2).max(12) });
export type RentParams = z.infer<typeof rentParamsSchema>;

export const rentAutopayInputSchema = z.object({ autopay: z.boolean() });
export type RentAutopayInput = z.infer<typeof rentAutopayInputSchema>;

export const rentIntentInputSchema = z.object({ method: z.enum(CHECKOUT_PAYMENT_METHODS).default('card') });
export type RentIntentInput = z.input<typeof rentIntentInputSchema>;

export interface RentIntentDto {
  mode: 'stripe' | 'simulated';
  clientSecret: string | null;
  publishableKey: string | null;
  seq: number;
  amount: Satang;
  currency: 'THB';
}

export interface RentPaymentDto {
  seq: number;
  start: IsoDate;
  end: IsoDate;
  noticeOn: IsoDate;
  dueOn: IsoDate;
  /** Late rent: the last day to pay, and the day the stay ends if it isn't paid. */
  payBy: IsoDate;
  endsOn: IsoDate;
  amount: Satang;
  status: RentPaymentStatus;
  paidAt: string | null;
  method: PaymentMethod | null;
  last4: string | null;
  /** Charged to the saved card on the due day. */
  autopaid: boolean;
  /** The saved card was declined on the due day. */
  declined: boolean;
  /** Ended for unpaid rent: the days stayed and what came off the deposit. */
  termination: { daysStayed: number; rentOwed: Satang; fromDeposit: Satang; stillOwed: Satang } | null;
  /** Host and admin viewers: the host's payout for this month. */
  payout: { amount: Satang; status: PayoutStatus; releaseAt: string } | null;
}

export interface RentScheduleDto {
  bookingId: string;
  months: RentPaymentDto[];
  /** The guest's setting; it charges only with a saved card. */
  autopay: boolean;
  card: { brand: string; last4: string } | null;
  /** The month the guest can pay now (the earliest due or late one), or null. */
  payableSeq: number | null;
  deposit: { held: Satang; used: Satang };
  /** Set when the stay was ended for unpaid rent. */
  terminatedOn: IsoDate | null;
}

const CARD_BRANDS: Record<string, string> = { visa: 'Visa', mastercard: 'Mastercard', amex: 'Amex', jcb: 'JCB', unionpay: 'UnionPay' };

/** 'Visa ending 4242' */
export const cardLabel = (card: { brand: string; last4: string }) => `${CARD_BRANDS[card.brand] ?? 'Card'} ending ${card.last4}`;
