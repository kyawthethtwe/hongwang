import type { DepositDto } from '@hongwang/shared';
import { describe, expect, it } from 'vitest';
import { depositBadge, depositNote } from './deposit-format';

const deposit = (over: Partial<DepositDto> = {}): DepositDto => ({
  held: 3_600_000,
  usedForRent: 0,
  left: 3_600_000,
  status: 'open',
  sendBy: '2027-04-18',
  respondBy: null,
  sentAt: null,
  items: [],
  itemsTotal: 0,
  answer: null,
  kept: null,
  refunded: null,
  settledAt: null,
  dispute: null,
  ...over,
});

describe('depositNote', () => {
  it('tells each side the day that matters to them', () => {
    expect(depositNote(deposit(), 'guest', 'Ploy')).toContain('Ploy has until Sun, Apr 18 to check the room');
    expect(depositNote(deposit(), 'host', 'Daniel')).toContain('Check the room by Sun, Apr 18');
    const sent = deposit({ status: 'proposed', respondBy: '2027-04-21' });
    expect(depositNote(sent, 'guest', 'Ploy')).toContain('by Wed, Apr 21');
    expect(depositNote(sent, 'host', 'Daniel')).toContain('No answer counts as agreed');
  });

  it('says who got what once settled', () => {
    const settled = deposit({ status: 'settled', kept: 65_000, refunded: 3_535_000 });
    expect(depositNote(settled, 'guest', 'Ploy')).toMatch(/^Ploy keeps ฿650\. ฿35,350 is on its way back/);
    expect(depositNote(settled, 'host', 'Daniel')).toBe('You get ฿650, with no host fee. ฿35,350 went back to Daniel.');
    expect(depositNote(deposit({ status: 'settled', kept: 0, refunded: 3_600_000 }), 'host', 'Daniel')).toBe('฿36,000 went back to Daniel.');
    expect(depositNote(deposit({ status: 'settled', kept: 0, refunded: 0 }), 'guest', 'Ploy')).toBe('There was nothing left to give back.');
  });
});

describe('depositBadge', () => {
  it('points at the side that has to act', () => {
    expect(depositBadge({ status: 'open' }, 'host').label).toBe('Check the room');
    expect(depositBadge({ status: 'proposed' }, 'guest').label).toBe('Your answer needed');
  });
});
