import { describe, expect, it } from 'vitest';
import { roomSummary } from './room-summary';

const room = {
  roomType: 'entire_place',
  propertyType: 'condo',
  area: 'Ari',
  transit: { station: 'BTS Ari', walkMinutes: 4 },
  maxGuests: 2,
  basePrice: 120_000,
  monthly: null,
} as const;

describe('roomSummary', () => {
  it('says what, where, for how many and how much', () => {
    expect(roomSummary(room)).toBe('Entire condo in Ari, Bangkok, 4 min walk to BTS Ari. Sleeps 2 people. ฿1,200 a night.');
  });

  it('covers a room in a shared home and the monthly price', () => {
    const monthly = { price: 1_800_000 } as never;
    expect(roomSummary({ ...room, roomType: 'private_room', propertyType: 'apartment', transit: null, maxGuests: 1, monthly })).toBe(
      'Private room in an apartment in Ari, Bangkok. Sleeps 1 person. ฿1,200 a night or ฿18,000 a month.',
    );
  });
});
