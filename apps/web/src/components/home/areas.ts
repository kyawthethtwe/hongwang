import type { ListingSummaryDto, PlaceDto, Satang } from '@hongwang/shared';

export interface AreaSummary {
  slug: string;
  name: string;
  station: string | null;
  rooms: number;
  from: Satang;
}

/** Neighbourhoods that have rooms, most rooms first, each with its cheapest night and nearest station. */
export function summarizeAreas(listings: ListingSummaryDto[], places: PlaceDto[]): AreaSummary[] {
  const slugs = new Map(places.map((p) => [p.name, p.slug]));
  const areas = new Map<string, AreaSummary & { walk: number }>();
  for (const l of listings) {
    const slug = slugs.get(l.area);
    if (!slug) continue;
    const walk = l.transit?.walkMinutes ?? Infinity;
    const a = areas.get(slug);
    if (!a) {
      areas.set(slug, { slug, name: l.area, station: l.transit?.station ?? null, rooms: 1, from: l.basePrice, walk });
      continue;
    }
    a.rooms += 1;
    a.from = Math.min(a.from, l.basePrice);
    if (walk < a.walk) {
      a.walk = walk;
      a.station = l.transit!.station;
    }
  }
  return [...areas.values()]
    .sort((a, b) => b.rooms - a.rooms || a.from - b.from)
    .map(({ slug, name, station, rooms, from }) => ({ slug, name, station, rooms, from }));
}
