import type { ListingSummaryDto } from '@hongwang/shared';
import { describe, expect, it } from 'vitest';
import { LAST_GROUP_ZOOM, indexPins, pinsAt } from './pin-groups';

const room = (id: string, lat: number, lng: number, basePrice: number) => ({ id, basePrice, location: { lat, lng } }) as ListingSummaryDto;
// Two rooms about 300 m apart in Ari, one across the city in Silom.
const rooms = [room('a', 13.7797, 100.5446, 95_000), room('b', 13.7815, 100.5466, 75_000), room('c', 13.7286, 100.5343, 120_000)];
const index = indexPins(rooms, (l) => l.basePrice);

describe('pinsAt', () => {
  it('groups neighbours when zoomed out, with the count and the cheapest price', () => {
    const pins = pinsAt(index, 12.4);
    const group = pins.find((p) => p.kind === 'group');
    expect(group).toMatchObject({ rooms: 2, from: 75_000 });
    expect(group?.kind === 'group' && [...group.listingIds].sort()).toEqual(['a', 'b']);
    expect(pins.filter((p) => p.kind === 'room').map((p) => p.kind === 'room' && p.listing.id)).toEqual(['c']);
  });

  it('gives every room its own pin once zoomed in', () => {
    const pins = pinsAt(index, LAST_GROUP_ZOOM + 1);
    expect(pins.every((p) => p.kind === 'room')).toBe(true);
    expect(pins).toHaveLength(3);
  });

  it('has no pins without rooms', () => {
    expect(pinsAt(indexPins([], (l) => l.basePrice), 12)).toEqual([]);
  });
});
