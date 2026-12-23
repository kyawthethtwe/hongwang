import { describe, expect, it } from 'vitest';
import { guestRefund, hostCancellationRefund } from './cancellation';
import { payoutAccountInputSchema } from './schemas/payouts';
import { hostPayoutAfterRefund, payoutReleaseAt } from './payouts';

// The seed's worked example: 3 nights ฿3,600 + cleaning ฿300, host fee ฿180 -> payout ฿3,720.
const paid = { nightsTotal: 360000, cleaningFee: 30000, serviceFee: 39000, total: 429000, hostPayout: 372000 };

describe('payout release', () => {
  it('is 24 hours after the listing’s check-in time, Bangkok', () => {
    expect(payoutReleaseAt('2026-12-12', '14:00').toISOString()).toBe('2026-12-13T07:00:00.000Z');
    expect(payoutReleaseAt('2026-12-12', '09:30').toISOString()).toBe('2026-12-13T02:30:00.000Z');
  });

  it('falls back to 14:00 for a malformed time', () => {
    expect(payoutReleaseAt('2026-12-12', '2pm').toISOString()).toBe('2026-12-13T07:00:00.000Z');
  });
});

describe('payout after a refund', () => {
  it('drops to zero on a full refund', () => {
    expect(hostPayoutAfterRefund(paid, guestRefund('moderate', '2026-12-20', '2026-12-01', paid))).toBe(0);
    expect(hostPayoutAfterRefund(paid, hostCancellationRefund('moderate', '2026-12-20', paid))).toBe(0);
  });

  it('keeps the unrefunded nights less 5% on a partial refund', () => {
    // Half the nights (฿1,800) and the cleaning go back: ฿1,800 - ฿90 fee.
    expect(hostPayoutAfterRefund(paid, guestRefund('moderate', '2026-12-20', '2026-12-18', paid))).toBe(171000);
  });

  it('is unchanged when nothing is refunded', () => {
    expect(hostPayoutAfterRefund(paid, guestRefund('flexible', '2026-12-20', '2026-12-20', paid))).toBe(372000);
  });
});

describe('payout account input', () => {
  it('accepts dashes and spaces in the account number', () => {
    expect(payoutAccountInputSchema.parse({ bank: 'kbank', accountName: ' Ploy K ', accountNumber: '123-4-56789-0' })).toEqual({
      bank: 'kbank',
      accountName: 'Ploy K',
      accountNumber: '1234567890',
    });
  });

  it('refuses a short number and an unknown bank', () => {
    expect(payoutAccountInputSchema.safeParse({ bank: 'kbank', accountName: 'Ploy', accountNumber: '12345' }).success).toBe(false);
    expect(payoutAccountInputSchema.safeParse({ bank: 'nope', accountName: 'Ploy', accountNumber: '1234567890' }).success).toBe(false);
  });
});
