import { summarizeAreas, type AreaRow } from './areas';

const row = (over: Partial<AreaRow> = {}): AreaRow => ({
  area: 'Ari',
  subdistrict: null,
  district: 'Phaya Thai',
  nearestStation: null,
  stationWalkMinutes: null,
  basePrice: 90_000,
  monthlyEnabled: false,
  monthlyPrice: 0,
  updatedAt: '2026-12-01T00:00:00Z',
  ...over,
});

describe('summarizeAreas', () => {
  it('sums up an area: rooms, prices, monthly stays, the shortest walk and the newest change', () => {
    const areas = summarizeAreas([
      row({ basePrice: 120_000, nearestStation: 'BTS Ari', stationWalkMinutes: 7, updatedAt: '2026-12-03T00:00:00Z' }),
      row({ basePrice: 75_000, nearestStation: 'BTS Sanam Pao', stationWalkMinutes: 2, monthlyEnabled: true, monthlyPrice: 1_800_000 }),
      row({ monthlyEnabled: true, monthlyPrice: 1_500_000 }),
    ]);
    expect(areas).toEqual([
      expect.objectContaining({
        slug: 'ari',
        name: 'Ari',
        station: 'BTS Ari',
        rooms: 3,
        priceFrom: 75_000,
        priceTo: 120_000,
        monthly: { rooms: 2, priceFrom: 1_500_000 },
        nearest: { station: 'BTS Sanam Pao', walkMinutes: 2 },
        updatedAt: '2026-12-03T00:00:00.000Z',
      }),
    ]);
  });

  it('puts the area with most rooms first, then the cheapest', () => {
    const slugs = (rows: AreaRow[]) => summarizeAreas(rows).map((a) => a.slug);
    const [silom, ari] = [row({ area: 'Silom', basePrice: 80_000 }), row()];
    expect(slugs([ari, silom, ari])).toEqual(['ari', 'silom']);
    expect(slugs([ari, silom])).toEqual(['silom', 'ari']);
  });

  it('matches names loosely, and leaves out areas without a page', () => {
    expect(summarizeAreas([row({ area: ' thong lo ' }), row({ area: 'Nowhere' }), row({ area: 'Bangkok' })]).map((a) => a.slug)).toEqual(['thong-lo']);
  });
});
