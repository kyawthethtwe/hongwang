import type { ListingSummaryDto, PlaceDto } from '@hongwang/shared';
import { describe, expect, it } from 'vitest';
import { summarizeAreas } from './areas';

const place = (slug: string, name: string) => ({ slug, name, label: `${name}, Bangkok` }) as PlaceDto;
const room = (area: string, basePrice: number, station: string | null, walkMinutes = 5) =>
  ({ area, basePrice, transit: station ? { station, walkMinutes } : null }) as ListingSummaryDto;
const places = [place('ari', 'Ari'), place('silom', 'Silom')];

describe('summarizeAreas', () => {
  it('counts rooms and keeps the cheapest night and the nearest station', () => {
    const [ari] = summarizeAreas([room('Ari', 120_000, 'BTS Ari', 7), room('Ari', 75_000, 'BTS Sanam Pao', 2)], places);
    expect(ari).toEqual({ slug: 'ari', name: 'Ari', station: 'BTS Sanam Pao', rooms: 2, from: 75_000 });
  });

  it('puts the area with most rooms first, then the cheapest', () => {
    const rooms = [room('Silom', 90_000, null), room('Ari', 120_000, null), room('Ari', 130_000, null)];
    expect(summarizeAreas(rooms, places).map((a) => a.slug)).toEqual(['ari', 'silom']);
    expect(summarizeAreas(rooms.slice(0, 2), places).map((a) => a.slug)).toEqual(['silom', 'ari']);
  });

  it('leaves out areas the search doesn’t know', () => {
    expect(summarizeAreas([room('Nowhere', 50_000, null)], places)).toEqual([]);
  });
});
