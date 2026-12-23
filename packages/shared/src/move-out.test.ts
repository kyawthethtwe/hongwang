import { describe, expect, it } from 'vitest';
import {
  depositDecision,
  depositItemsTotal,
  depositRespondBy,
  depositSendBy,
  extensionAskBy,
  extensionOptions,
  lastMonthRent,
  leaveWindow,
  splitDeposit,
} from './move-out';
import { rentHostPayout } from './rent';

// Daniel at Ploy's (designs E3, E5): Jan 15 – Apr 15, 2027, ฿18,000 a month, ฿36,000 deposit.
const checkOut = '2027-04-15';
const march = { start: '2027-03-15', end: '2027-04-15', amount: 1_800_000 };

describe('leaving early', () => {
  it('needs 30 days, up to the day before the current move-out', () => {
    expect(leaveWindow({ checkOut, paidUntil: '2027-03-15' }, '2027-03-10')).toEqual({ earliest: '2027-04-09', latest: '2027-04-14' });
    expect(leaveWindow({ checkOut, paidUntil: '2027-03-15' }, '2027-03-15')).toEqual({ earliest: '2027-04-14', latest: '2027-04-14' });
    expect(leaveWindow({ checkOut, paidUntil: '2027-03-15' }, '2027-03-16')).toBeNull();
  });

  it('keeps a month that is already paid', () => {
    expect(leaveWindow({ checkOut: '2027-07-15', paidUntil: checkOut }, '2027-03-15')?.earliest).toBe(checkOut);
    expect(leaveWindow({ checkOut, paidUntil: checkOut }, '2027-03-10')).toBeNull();
  });

  it('charges the last month for the days stayed', () => {
    const last = lastMonthRent(march, '2027-04-09');
    expect(last).toEqual({ days: 25, daysInMonth: 31, amount: 1_451_600 });
    expect(rentHostPayout(last.amount)).toBe(1_379_000);
    expect(lastMonthRent(march, checkOut).amount).toBe(1_800_000);
  });
});

describe('staying longer', () => {
  it('offers whole months up to the longest stay', () => {
    expect(extensionAskBy(checkOut)).toBe('2027-04-08');
    expect(extensionOptions({ moveIn: '2027-01-15', months: 3 }, 6)).toEqual([
      { months: 1, until: '2027-05-15' },
      { months: 2, until: '2027-06-15' },
      { months: 3, until: '2027-07-15' },
    ]);
    expect(extensionOptions({ moveIn: '2027-01-15', months: 7 }, 7)).toEqual([]);
    expect(extensionOptions({ moveIn: '2027-01-15', months: 11 }, 24)).toHaveLength(1);
  });

  it('counts from the move-in day, so a 31st stays a 31st', () => {
    expect(extensionOptions({ moveIn: '2027-01-31', months: 1 }, 3).map((o) => o.until)).toEqual(['2027-03-31', '2027-04-30']);
  });
});

describe('the deposit', () => {
  it('gives each side 3 days, inside the 7 days to refund', () => {
    expect(depositSendBy(checkOut)).toBe('2027-04-18');
    expect(depositRespondBy(checkOut)).toBe('2027-04-18');
    expect(depositRespondBy(depositSendBy(checkOut))).toBe('2027-04-21');
  });

  it('splits what is left between the host and the guest', () => {
    expect(depositItemsTotal([{ amount: 65_000 }, { amount: 10_000 }])).toBe(75_000);
    expect(splitDeposit(3_600_000, 65_000)).toEqual({ kept: 65_000, refund: 3_535_000 });
    expect(splitDeposit(50_000, 65_000)).toEqual({ kept: 50_000, refund: 0 });
    expect(splitDeposit(0, 65_000)).toEqual({ kept: 0, refund: 0 });
  });

  it('names an admin decision from the guest’s side', () => {
    expect(depositDecision(65_000, 0)).toBe('full');
    expect(depositDecision(65_000, 30_000)).toBe('partial');
    expect(depositDecision(65_000, 65_000)).toBe('none');
  });
});
