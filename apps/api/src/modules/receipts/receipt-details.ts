import { addMonths, nightsPriceLabel, PAYMENT_METHOD_LABELS, type IsoDate, type PaymentMethod } from '@hongwang/shared';
import type { bookings, listings, payments, rentPayments, users } from '../../database/schema';
import type { ReceiptDetails } from '../../database/schema/receipts';
import { formatEmailPeriod } from '../bookings/booking-format';

export interface ReceiptSource {
  payment: Pick<typeof payments.$inferSelect, 'amount' | 'method' | 'last4' | 'paidAt' | 'createdAt'>;
  booking: Pick<
    typeof bookings.$inferSelect,
    | 'ref'
    | 'stayType'
    | 'checkIn'
    | 'checkOut'
    | 'nightlyPrices'
    | 'nightsSubtotal'
    | 'weeklyDiscount'
    | 'offerDiscount'
    | 'cleaningFee'
    | 'serviceFee'
    | 'monthlyRent'
    | 'deposit'
  >;
  /** A later month's rent; null for the checkout payment. */
  month: Pick<typeof rentPayments.$inferSelect, 'periodStart' | 'periodEnd'> | null;
  listing: Pick<typeof listings.$inferSelect, 'title' | 'area' | 'province'>;
  guest: Pick<typeof users.$inferSelect, 'firstName' | 'lastName'>;
}

const paidWith = (method: PaymentMethod | null, last4: string | null) =>
  `${PAYMENT_METHOD_LABELS[method ?? 'card']}${last4 ? ` •••• ${last4}` : ''}`;

/** Owner: Bookings & Payments module. Copies what the receipt says from the booking as it is now. */
export function receiptDetails({ payment, booking: b, month, listing, guest }: ReceiptSource, test: boolean): ReceiptDetails {
  const period = periodOf(b, month);
  return {
    ref: b.ref,
    guestName: `${guest.firstName} ${guest.lastName}`.trim(),
    listingTitle: listing.title,
    area: [listing.area, listing.province].filter(Boolean).join(', '),
    period,
    lines: linesOf(b, period, month ? payment.amount : null),
    total: payment.amount,
    paidWith: paidWith(payment.method, payment.last4),
    paidAt: (payment.paidAt ?? payment.createdAt).toISOString(),
    test,
  };
}

function periodOf(b: ReceiptSource['booking'], month: ReceiptSource['month']): ReceiptDetails['period'] {
  if (month) return { kind: 'month', start: month.periodStart, end: month.periodEnd };
  if (b.stayType === 'monthly') return { kind: 'month', start: b.checkIn, end: addMonths(b.checkIn, 1) };
  return { kind: 'stay', start: b.checkIn, end: b.checkOut };
}

function linesOf(b: ReceiptSource['booking'], period: { start: IsoDate; end: IsoDate }, rentPaid: number | null): ReceiptDetails['lines'] {
  const rentLabel = `Rent, ${formatEmailPeriod(period.start, period.end)}`;
  if (rentPaid !== null) return [{ label: rentLabel, amount: rentPaid }];
  if (b.stayType === 'monthly') {
    return [
      { label: rentLabel, amount: b.monthlyRent ?? 0 },
      ...(b.deposit ? [{ label: 'Deposit, held until you move out', amount: b.deposit }] : []),
    ];
  }
  return [
    { label: nightsPriceLabel(b.nightlyPrices, b.nightsSubtotal), amount: b.nightsSubtotal },
    ...(b.weeklyDiscount ? [{ label: 'Weekly discount', amount: -b.weeklyDiscount }] : []),
    ...(b.offerDiscount ? [{ label: 'Special offer', amount: -b.offerDiscount }] : []),
    ...(b.cleaningFee ? [{ label: 'Cleaning fee', amount: b.cleaningFee }] : []),
    { label: 'Service fee', amount: b.serviceFee },
  ];
}
