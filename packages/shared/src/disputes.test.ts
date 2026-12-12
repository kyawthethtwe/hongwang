import { describe, expect, it } from 'vitest';
import { disputeRefund, disputeWindow } from './disputes';
import { hostPayoutAfterRefund } from './payouts';
import { decideDisputeInputSchema } from './schemas/disputes';

// Design D1 (DP-1042): 3 nights at ฿1,800, cleaning ฿300, service fee ฿570 -> guest paid ฿6,270, host ฿5,430.
const paid = { nights: 3, nightsTotal: 540000, cleaningFee: 30000, serviceFee: 57000, total: 627000, hostPayout: 543000 };

describe('dispute refunds', () => {
  it('full: everything back, the host keeps nothing', () => {
    const r = disputeRefund(paid, { decision: 'full' });
    expect(r.refundTotal).toBe(627000);
    expect(hostPayoutAfterRefund(paid, r)).toBe(0);
  });

  it('two nights and cleaning: ฿3,900 back, the host keeps ฿1,710 (the design numbers)', () => {
    const r = disputeRefund(paid, { decision: 'partial', nights: 2, cleaning: true });
    expect(r.refundTotal).toBe(390000);
    expect(hostPayoutAfterRefund(paid, r)).toBe(171000);
  });

  it('partial without cleaning keeps the cleaning fee with the host', () => {
    const r = disputeRefund(paid, { decision: 'partial', nights: 1, cleaning: false });
    expect(r.refundTotal).toBe(180000);
    expect(hostPayoutAfterRefund(paid, r)).toBe(360000 + 30000 - 18000);
  });

  it('never refunds more nights than the stay had, and never the service fee on a partial', () => {
    const r = disputeRefund(paid, { decision: 'partial', nights: 9, cleaning: true });
    expect(r.refundTotal).toBe(570000);
    expect(r.lines.find((l) => l.label === 'Service fee')?.refund).toBe(0);
  });

  it('none: the payout stays as it was', () => {
    const r = disputeRefund(paid, { decision: 'none' });
    expect(r.refundTotal).toBe(0);
    expect(hostPayoutAfterRefund(paid, r)).toBe(543000);
  });

  it('a partial decision needs the number of nights', () => {
    expect(decideDisputeInputSchema.safeParse({ decision: 'partial', note: 'Air-con broken two nights' }).success).toBe(false);
    expect(decideDisputeInputSchema.safeParse({ decision: 'full', note: 'Air-con broken two nights' }).success).toBe(true);
  });
});

describe('report window', () => {
  it('opens on the check-in day and closes when the payout releases', () => {
    const w = disputeWindow('2026-12-08', '14:00');
    expect(w.opensAt.toISOString()).toBe('2026-12-07T17:00:00.000Z');
    expect(w.closesAt.toISOString()).toBe('2026-12-09T07:00:00.000Z');
  });
});
