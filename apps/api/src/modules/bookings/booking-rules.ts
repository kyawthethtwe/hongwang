import {
  addDays,
  addMonths,
  freeCancellationUntil,
  guestRefund,
  hostCancellationRefund,
  MONTHLY_REFUND_LINES,
  monthlyFreeCancellationUntil,
  monthlyGuestRefund,
  monthlyHostRefund,
  nightsBetween,
  type BookingActor,
  type BookingStatus,
  type CancellationPolicy,
  type IsoDate,
  type MyBookingsQuery,
  type QuoteReason,
  type RefundQuote,
  type Satang,
  type StayType,
} from '@hongwang/shared';

/**
 * Pure booking rules (no DB): listing rules for a stay, the /bookings/mine tabs and which refund
 * applies to a cancellation. BookingsService wires them to the database.
 */

export interface StayRules {
  minNights: number;
  maxNights: number;
  maxGuests: number;
  advanceNoticeDays: number;
  bookingWindowMonths: number;
  minMonths?: number;
  maxMonths?: number;
}

export interface StayRequest {
  checkIn: IsoDate;
  checkOut: IsoDate;
  guests: number;
}

/**
 * Listing rules a stay breaks, in a stable order. Availability ('unavailable') needs the database
 * and is added by the caller.
 * - advance_notice: check-in earlier than today + advanceNoticeDays (or in the past).
 * - booking_window: a night falls after today + bookingWindowMonths.
 */
export function stayRuleViolations(rules: StayRules, stay: StayRequest, today: IsoDate): QuoteReason[] {
  const reasons: QuoteReason[] = [];
  const nights = nightsBetween(stay.checkIn, stay.checkOut);
  if (nights < rules.minNights) reasons.push('min_nights');
  if (nights > rules.maxNights) reasons.push('max_nights');
  if (stay.guests > rules.maxGuests) reasons.push('max_guests');
  if (stay.checkIn < addDays(today, Math.max(0, rules.advanceNoticeDays))) reasons.push('advance_notice');
  if (stay.checkOut > addMonths(today, rules.bookingWindowMonths)) reasons.push('booking_window');
  return reasons;
}

export interface MonthlyRules extends StayRules {
  monthlyEnabled: boolean;
  minMonths: number;
  maxMonths: number;
}

export interface MonthlyRequest {
  moveIn: IsoDate;
  months: number;
  guests: number;
}

/**
 * Rules a monthly stay breaks (design E2). Availability needs the database and is added by the caller.
 * Notice applies to the move-in day, and the booking window to move-in only, so a year's stay can
 * start near the end of the window.
 */
export function monthlyRuleViolations(rules: MonthlyRules, stay: MonthlyRequest, today: IsoDate): QuoteReason[] {
  const reasons: QuoteReason[] = [];
  if (!rules.monthlyEnabled) reasons.push('monthly_off');
  if (stay.months < rules.minMonths) reasons.push('min_months');
  if (stay.months > rules.maxMonths) reasons.push('max_months');
  if (stay.guests > rules.maxGuests) reasons.push('max_guests');
  if (stay.moveIn < addDays(today, Math.max(0, rules.advanceNoticeDays))) reasons.push('advance_notice');
  if (stay.moveIn > addMonths(today, rules.bookingWindowMonths)) reasons.push('booking_window');
  return reasons;
}

const months = (n: number) => `${n} month${n === 1 ? '' : 's'}`;

export const QUOTE_REASON_MESSAGES: Record<QuoteReason, (r: StayRules) => string> = {
  min_nights: (r) => `This place has a ${r.minNights}-night minimum`,
  max_nights: (r) => `Stays here can be at most ${r.maxNights} nights`,
  max_guests: (r) => `This place fits at most ${r.maxGuests} guest${r.maxGuests === 1 ? '' : 's'}`,
  unavailable: () => 'Some of those nights are already booked',
  advance_notice: (r) =>
    r.advanceNoticeDays > 0
      ? `The host needs ${r.advanceNoticeDays} day${r.advanceNoticeDays === 1 ? '' : 's'} notice before check-in`
      : 'Check-in can’t be in the past',
  booking_window: (r) => `The host takes bookings up to ${r.bookingWindowMonths} months ahead`,
  own_listing: () => 'You can’t book your own listing',
  monthly_off: () => 'This place doesn’t take monthly stays',
  min_months: (r) => `The shortest stay here is ${months(r.minMonths ?? 1)}`,
  max_months: (r) => `Stays here can be at most ${months(r.maxMonths ?? 12)}`,
};

export type BookingTab = MyBookingsQuery['tab'];

export const TAB_STATUSES = {
  upcoming: ['requested', 'payment_hold', 'confirmed'],
  cancelled: ['cancelled', 'rejected', 'expired'],
} as const satisfies Partial<Record<BookingTab, readonly BookingStatus[]>>;

/**
 * Which /bookings/mine tab a booking belongs to (mirrors the SQL in BookingsService.tabWhere):
 *   upcoming:  requested | payment_hold | confirmed, with check_out >= today
 *   past:      completed, or confirmed with check_out < today
 *   cancelled: cancelled | rejected | expired
 * A request or hold whose stay has already ended belongs to no tab (the sweep expires it).
 */
export function bookingTab(status: BookingStatus, checkOut: IsoDate, today: IsoDate): BookingTab | null {
  if ((TAB_STATUSES.cancelled as readonly BookingStatus[]).includes(status)) return 'cancelled';
  if (status === 'completed') return 'past';
  if (status === 'confirmed') return checkOut >= today ? 'upcoming' : 'past';
  return checkOut >= today ? 'upcoming' : null;
}

export interface CancellableBooking {
  status: BookingStatus;
  stayType?: StayType;
  monthlyRent?: Satang | null;
  deposit?: Satang;
  cancellationPolicy: CancellationPolicy;
  checkIn: IsoDate;
  nightsTotal: Satang;
  cleaningFee: Satang;
  serviceFee: Satang;
  total: Satang;
  hostPayout: Satang;
}

/** Nothing has been charged yet (requested / payment_hold): nothing to refund, no fee. */
function nothingCharged(b: CancellableBooking): RefundQuote {
  if (b.stayType === 'monthly') {
    return {
      kind: 'full',
      refundTotal: 0,
      lines: [
        { label: MONTHLY_REFUND_LINES.firstMonth, paid: 0, refund: 0 },
        { label: MONTHLY_REFUND_LINES.deposit, paid: 0, refund: 0 },
      ],
      freeCancellationUntil: monthlyFreeCancellationUntil(b.checkIn),
      hostPenalty: 0,
    };
  }
  return {
    kind: 'full',
    refundTotal: 0,
    lines: [
      { label: 'Nights', paid: 0, refund: 0 },
      { label: 'Cleaning fee', paid: 0, refund: 0 },
      { label: 'Service fee', paid: 0, refund: 0 },
    ],
    freeCancellationUntil: freeCancellationUntil(b.cancellationPolicy, b.checkIn),
    hostPenalty: 0,
  };
}

/** A monthly stay that has started can't be cancelled: leaving early (30 days' notice) applies. */
export const monthlyStayStarted = (b: Pick<CancellableBooking, 'stayType' | 'status' | 'checkIn'>, today: IsoDate) =>
  b.stayType === 'monthly' && b.status === 'confirmed' && today >= b.checkIn;

/**
 * The refund a cancellation by `actor` gets:
 * - before payment (requested, payment_hold): nothing was charged, so nothing to refund;
 * - guest cancels a confirmed stay: the listing's policy (guestRefund);
 * - host cancels a confirmed stay: full refund to the guest, host pays a fee (hostCancellationRefund);
 * - admin cancels: full refund, no host fee (support decides any penalty separately).
 */
export function refundFor(b: CancellableBooking, actor: BookingActor, today: IsoDate): RefundQuote {
  if (b.status !== 'confirmed') return nothingCharged(b);
  if (b.stayType === 'monthly') {
    const paid = { rent: b.monthlyRent ?? b.nightsTotal, deposit: b.deposit ?? 0, hostPayout: b.hostPayout };
    if (actor === 'guest') return monthlyGuestRefund(b.checkIn, today, paid);
    const refund = monthlyHostRefund(b.checkIn, paid);
    return actor === 'host' ? refund : { ...refund, hostPenalty: 0 };
  }
  switch (actor) {
    case 'guest':
      return guestRefund(b.cancellationPolicy, b.checkIn, today, b);
    case 'host':
      return hostCancellationRefund(b.cancellationPolicy, b.checkIn, b);
    default:
      return { ...hostCancellationRefund(b.cancellationPolicy, b.checkIn, b), hostPenalty: 0 };
  }
}
