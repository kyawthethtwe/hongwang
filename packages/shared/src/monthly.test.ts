import { describe, expect, it } from 'vitest';
import {
  monthlyGuestRefund,
  monthlyHostRefund,
  monthlyPeriods,
  quoteMonthlyStay,
  type MonthlyTerms,
} from './monthly';
import { hostPayoutAfterRefund } from './payouts';

// The design story (boards E1–E5): Ploy's 1-bed, ฿18,000 a month, 2 months' deposit, ฿7/kWh, ฿20/m³.
const terms: MonthlyTerms = {
  price: 1_800_000,
  depositMonths: 2,
  minMonths: 3,
  maxMonths: 12,
  electricityRate: 700,
  waterRate: 2_000,
};

describe('quoteMonthlyStay', () => {
  it('charges the first month and the deposit up front, and takes 5% of the rent from the host', () => {
    const q = quoteMonthlyStay(terms, '2027-01-15', 3);
    expect(q.moveOut).toBe('2027-04-15');
    expect(q.firstPayment).toBe(5_400_000);
    expect(q.deposit).toBe(3_600_000);
    expect(q.hostFee).toBe(90_000);
    expect(q.hostPayout).toBe(1_710_000);
    // 220 kWh x ฿7 + 6 m³ x ฿20 = ฿1,660
    expect(q.typicalUtilities).toBe(166_000);
  });

  it('bills each later month 7 days before it starts, due on its first day', () => {
    expect(monthlyPeriods('2027-01-15', 3)).toEqual([
      { seq: 1, start: '2027-01-15', end: '2027-02-15', issueOn: '2027-01-15', dueOn: '2027-01-15' },
      { seq: 2, start: '2027-02-15', end: '2027-03-15', issueOn: '2027-02-08', dueOn: '2027-02-15' },
      { seq: 3, start: '2027-03-15', end: '2027-04-15', issueOn: '2027-03-08', dueOn: '2027-03-15' },
    ]);
  });

  it('counts months from the move-in day, so a 31st move-in keeps the 31st', () => {
    expect(monthlyPeriods('2027-01-31', 3).map((p) => p.start)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });

  it('has no deposit when the host asks for none', () => {
    const q = quoteMonthlyStay({ ...terms, depositMonths: 0 }, '2027-01-15', 1);
    expect(q.deposit).toBe(0);
    expect(q.firstPayment).toBe(1_800_000);
  });
});

describe('monthly cancellation before move-in', () => {
  const paid = { rent: 1_800_000, deposit: 3_600_000, hostPayout: 1_710_000 };

  it('gives everything back until 30 days before move-in', () => {
    const r = monthlyGuestRefund('2027-01-15', '2026-12-16', paid);
    expect(r.kind).toBe('full');
    expect(r.refundTotal).toBe(5_400_000);
    expect(r.freeCancellationUntil).toBe('2026-12-16');
  });

  it('then keeps the first month for the host and returns the deposit', () => {
    const r = monthlyGuestRefund('2027-01-15', '2026-12-17', paid);
    expect(r.kind).toBe('partial');
    expect(r.refundTotal).toBe(3_600_000);
    // The host keeps their full share of the first month.
    expect(hostPayoutAfterRefund({ nightsTotal: 1_800_000, cleaningFee: 0, hostPayout: 1_710_000 }, r)).toBe(1_710_000);
  });

  it('refunds everything when the host cancels, and charges the host 10% of their share', () => {
    const r = monthlyHostRefund('2027-01-15', paid);
    expect(r.refundTotal).toBe(5_400_000);
    expect(r.hostPenalty).toBe(171_000);
    expect(hostPayoutAfterRefund({ nightsTotal: 1_800_000, cleaningFee: 0, hostPayout: 1_710_000 }, r)).toBe(0);
  });
});
