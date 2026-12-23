import { describe, expect, it } from 'vitest';
import { guestRefund, hostCancellationRefund } from './cancellation';
import { nextStatus } from './booking-state';
import { nightsPriceLabel, offerPriceError, quoteStay, stayFees } from './pricing';

// Numbers from the design: Sunny studio, ฿1,200 x 3 nights, ฿300 cleaning.
const studio = { checkIn: '2026-12-12', checkOut: '2026-12-15', basePrice: 120000, cleaningFee: 30000 };

describe('nightsPriceLabel', () => {
  it('shows the price per night, or the average when nights differ', () => {
    const night = (date: string, price: number) => ({ date, price });
    expect(nightsPriceLabel([night('2026-12-12', 120000), night('2026-12-13', 120000)], 240000)).toBe('฿1,200 × 2 nights');
    expect(nightsPriceLabel([night('2026-12-12', 120000)], 120000)).toBe('฿1,200 × 1 night');
    expect(nightsPriceLabel([night('2026-12-12', 120000), night('2026-12-13', 140000)], 260000)).toBe('2 nights (avg ฿1,300)');
  });
});

describe('quoteStay', () => {
  it('matches the checkout design totals', () => {
    const q = quoteStay(studio);
    expect(q.nights).toBe(3);
    expect(q.nightsTotal).toBe(360000);
    expect(q.serviceFee).toBe(39000);
    expect(q.total).toBe(429000);
    expect(q.hostFee).toBe(18000);
    expect(q.hostPayout).toBe(372000);
  });

  it('uses special prices and the weekly discount', () => {
    const q = quoteStay({
      checkIn: '2026-12-20',
      checkOut: '2026-12-27',
      basePrice: 120000,
      cleaningFee: 0,
      weeklyDiscountPct: 10,
      priceOverrides: { '2026-12-24': 200000 },
    });
    expect(q.nightsSubtotal).toBe(6 * 120000 + 200000);
    expect(q.weeklyDiscount).toBe(92000);
  });
});

describe('cancellation', () => {
  const paid = quoteStay(studio);
  it('moderate: half the nights back inside 5 days (design B2: ฿2,100)', () => {
    const r = guestRefund('moderate', '2026-12-12', '2026-12-10', paid);
    expect(r.kind).toBe('partial');
    expect(r.refundTotal).toBe(210000);
    expect(r.freeCancellationUntil).toBe('2026-12-07');
  });
  it('moderate: full refund before the window', () => {
    expect(guestRefund('moderate', '2026-12-12', '2026-12-07', paid).refundTotal).toBe(429000);
  });
  it('host cancel: full refund, 10% payout penalty (design C6: ฿372)', () => {
    const r = hostCancellationRefund('moderate', '2026-12-12', paid);
    expect(r.refundTotal).toBe(429000);
    expect(r.hostPenalty).toBe(37200);
  });
});

describe('state machine', () => {
  it('only hosts approve, only the system confirms payment', () => {
    expect(nextStatus('requested', 'approve', 'host')).toBe('payment_hold');
    expect(nextStatus('requested', 'approve', 'guest')).toBeNull();
    expect(nextStatus('payment_hold', 'pay', 'system')).toBe('confirmed');
    expect(nextStatus('confirmed', 'cancel', 'host')).toBe('cancelled');
    expect(nextStatus('completed', 'cancel', 'admin')).toBeNull();
  });
});

describe('special offers', () => {
  it('works the fees out from the offered price, like a normal quote', () => {
    const q = quoteStay(studio);
    expect(stayFees(q.nightsTotal, q.cleaningFee)).toEqual({ serviceFee: q.serviceFee, total: q.total, hostFee: q.hostFee, hostPayout: q.hostPayout });
    // ฿3,000 instead of ฿3,600 for the nights, ฿300 cleaning.
    expect(stayFees(300000, 30000)).toEqual({ serviceFee: 33000, total: 363000, hostFee: 15000, hostPayout: 315000 });
  });

  it('takes a lower price, down to ฿100 a night', () => {
    expect(offerPriceError(300000, 360000, 3)).toBeNull();
    expect(offerPriceError(30000, 360000, 3)).toBeNull();
    expect(offerPriceError(360000, 360000, 3)).toBe('Offer less than ฿3,600, the price now');
    expect(offerPriceError(29900, 360000, 3)).toBe('Offer at least ฿300 (฿100 a night)');
  });

  it('lets only the guest accept, and only a request', () => {
    expect(nextStatus('requested', 'accept_offer', 'guest')).toBe('payment_hold');
    expect(nextStatus('requested', 'accept_offer', 'host')).toBeNull();
    expect(nextStatus('payment_hold', 'accept_offer', 'guest')).toBeNull();
  });
});
