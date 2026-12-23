import { quoteStay, type BookingStatus } from '@hongwang/shared';
import {
  bookingTab,
  monthlyRuleViolations,
  monthlyStayStarted,
  refundFor,
  stayRuleViolations,
  type CancellableBooking,
  type MonthlyRules,
  type StayRules,
} from './booking-rules';

const rules: StayRules = { minNights: 2, maxNights: 30, maxGuests: 2, advanceNoticeDays: 1, bookingWindowMonths: 3 };
const today = '2026-12-01';

describe('stayRuleViolations', () => {
  it('accepts a stay inside every rule', () => {
    expect(stayRuleViolations(rules, { checkIn: '2026-12-12', checkOut: '2026-12-15', guests: 2 }, today)).toEqual([]);
  });

  it('flags min and max nights', () => {
    expect(stayRuleViolations(rules, { checkIn: '2026-12-12', checkOut: '2026-12-13', guests: 1 }, today)).toEqual(['min_nights']);
    expect(stayRuleViolations(rules, { checkIn: '2026-12-02', checkOut: '2027-01-02', guests: 1 }, today)).toEqual(['max_nights']);
  });

  it('flags too many guests', () => {
    expect(stayRuleViolations(rules, { checkIn: '2026-12-12', checkOut: '2026-12-15', guests: 3 }, today)).toEqual(['max_guests']);
  });

  it('flags check-in inside the advance notice (and in the past)', () => {
    expect(stayRuleViolations(rules, { checkIn: '2026-12-01', checkOut: '2026-12-04', guests: 1 }, today)).toEqual(['advance_notice']);
    expect(stayRuleViolations(rules, { checkIn: '2026-12-02', checkOut: '2026-12-04', guests: 1 }, today)).toEqual([]);
    expect(
      stayRuleViolations({ ...rules, advanceNoticeDays: 0 }, { checkIn: '2026-11-30', checkOut: '2026-12-04', guests: 1 }, today),
    ).toEqual(['advance_notice']);
    expect(
      stayRuleViolations({ ...rules, advanceNoticeDays: 0 }, { checkIn: today, checkOut: '2026-12-04', guests: 1 }, today),
    ).toEqual([]);
  });

  it('flags nights beyond the booking window', () => {
    // window ends 2027-03-01: the last night may be Feb 28
    expect(stayRuleViolations(rules, { checkIn: '2027-02-27', checkOut: '2027-03-01', guests: 1 }, today)).toEqual([]);
    expect(stayRuleViolations(rules, { checkIn: '2027-02-28', checkOut: '2027-03-02', guests: 1 }, today)).toEqual(['booking_window']);
  });
});

describe('bookingTab', () => {
  const cases: [BookingStatus, string, string | null][] = [
    ['requested', '2026-12-05', 'upcoming'],
    ['payment_hold', '2026-12-01', 'upcoming'], // checks out today: still upcoming
    ['confirmed', '2026-12-05', 'upcoming'],
    ['confirmed', '2026-11-30', 'past'], // stay over, not completed yet
    ['completed', '2026-11-30', 'past'],
    ['cancelled', '2026-12-05', 'cancelled'],
    ['rejected', '2026-12-05', 'cancelled'],
    ['expired', '2026-11-01', 'cancelled'],
    ['requested', '2026-11-30', null],
  ];
  it.each(cases)('%s checking out %s -> %s', (status, checkOut, tab) => {
    expect(bookingTab(status, checkOut, today)).toBe(tab);
  });
});

describe('refundFor', () => {
  const q = quoteStay({ checkIn: '2026-12-12', checkOut: '2026-12-15', basePrice: 120000, cleaningFee: 30000 });
  const booking = (status: BookingStatus): CancellableBooking => ({
    status,
    cancellationPolicy: 'moderate',
    checkIn: '2026-12-12',
    nightsTotal: q.nightsTotal,
    cleaningFee: q.cleaningFee,
    serviceFee: q.serviceFee,
    total: q.total,
    hostPayout: q.hostPayout,
  });

  it('refunds nothing before payment, whoever cancels', () => {
    for (const status of ['requested', 'payment_hold'] as const) {
      const r = refundFor(booking(status), 'guest', '2026-12-11');
      expect(r.refundTotal).toBe(0);
      expect(r.hostPenalty).toBe(0);
      expect(r.lines.every((l) => l.paid === 0)).toBe(true);
    }
  });

  it('applies the policy when the guest cancels a confirmed stay (design B2: ฿2,100 back)', () => {
    expect(refundFor(booking('confirmed'), 'guest', '2026-12-07')).toMatchObject({ kind: 'full', refundTotal: 429000 });
    expect(refundFor(booking('confirmed'), 'guest', '2026-12-09')).toMatchObject({ kind: 'partial', refundTotal: 210000 });
    expect(refundFor(booking('confirmed'), 'guest', '2026-12-12')).toMatchObject({ kind: 'none', refundTotal: 0 });
  });

  it('refunds in full and charges the host 10% of payout when the host cancels (design C6: ฿372)', () => {
    expect(refundFor(booking('confirmed'), 'host', '2026-12-11')).toMatchObject({
      kind: 'full',
      refundTotal: 429000,
      hostPenalty: 37200,
    });
  });

  it('refunds in full with no host fee when an admin cancels', () => {
    expect(refundFor(booking('confirmed'), 'admin', '2026-12-12')).toMatchObject({ kind: 'full', refundTotal: 429000, hostPenalty: 0 });
  });
});

describe('monthly stays', () => {
  const monthly: MonthlyRules = { ...rules, monthlyEnabled: true, minMonths: 3, maxMonths: 12 };
  const ok = { moveIn: '2027-01-15', months: 3, guests: 1 };

  it('accepts a stay inside every rule; the window applies to move-in only', () => {
    expect(monthlyRuleViolations(monthly, ok, today)).toEqual([]);
    expect(monthlyRuleViolations(monthly, { ...ok, months: 12 }, today)).toEqual([]);
  });

  it('flags a place without monthly stays, the length, guests, notice and window', () => {
    expect(monthlyRuleViolations({ ...monthly, monthlyEnabled: false }, ok, today)).toEqual(['monthly_off']);
    expect(monthlyRuleViolations(monthly, { ...ok, months: 2 }, today)).toEqual(['min_months']);
    expect(monthlyRuleViolations({ ...monthly, maxMonths: 6 }, { ...ok, months: 9 }, today)).toEqual(['max_months']);
    expect(monthlyRuleViolations(monthly, { ...ok, guests: 3 }, today)).toEqual(['max_guests']);
    expect(monthlyRuleViolations(monthly, { ...ok, moveIn: '2026-12-01' }, today)).toEqual(['advance_notice']);
    expect(monthlyRuleViolations(monthly, { ...ok, moveIn: '2027-03-02' }, today)).toEqual(['booking_window']);
  });

  const paidMonthly = (status: BookingStatus): CancellableBooking => ({
    status,
    stayType: 'monthly',
    monthlyRent: 1_800_000,
    deposit: 3_600_000,
    cancellationPolicy: 'moderate',
    checkIn: '2027-01-15',
    nightsTotal: 1_800_000,
    cleaningFee: 0,
    serviceFee: 0,
    total: 5_400_000,
    hostPayout: 1_710_000,
  });

  it('refunds by the 30-day rule, not the listing’s nightly policy', () => {
    expect(refundFor(paidMonthly('confirmed'), 'guest', '2026-12-16')).toMatchObject({ kind: 'full', refundTotal: 5_400_000 });
    expect(refundFor(paidMonthly('confirmed'), 'guest', '2027-01-10')).toMatchObject({ kind: 'partial', refundTotal: 3_600_000 });
    expect(refundFor(paidMonthly('confirmed'), 'host', '2027-01-10')).toMatchObject({ refundTotal: 5_400_000, hostPenalty: 171_000 });
    expect(refundFor(paidMonthly('confirmed'), 'admin', '2027-01-10')).toMatchObject({ refundTotal: 5_400_000, hostPenalty: 0 });
    expect(refundFor(paidMonthly('payment_hold'), 'guest', '2027-01-10')).toMatchObject({ refundTotal: 0 });
  });

  it('can’t be cancelled once the stay has started', () => {
    expect(monthlyStayStarted(paidMonthly('confirmed'), '2027-01-14')).toBe(false);
    expect(monthlyStayStarted(paidMonthly('confirmed'), '2027-01-15')).toBe(true);
    expect(monthlyStayStarted({ ...paidMonthly('confirmed'), stayType: 'nightly' }, '2027-01-15')).toBe(false);
  });
});
