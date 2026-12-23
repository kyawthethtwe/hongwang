import type { AreaDto } from '@hongwang/shared';
import { sql, type SQL } from 'drizzle-orm';
import { BANGKOK_PLACES, normalize } from './places';
import { displayArea, transitOf, whereSql } from './search-sql';

export type AreaRow = {
  area: string;
  subdistrict: string | null;
  district: string | null;
  nearestStation: string | null;
  stationWalkMinutes: number | null;
  basePrice: number;
  monthlyEnabled: boolean;
  monthlyPrice: number;
  updatedAt: string | Date;
};

export function buildAreaRowsQuery(conditions: SQL[]): SQL {
  return sql`SELECT l.area, l.subdistrict, l.district, l.nearest_station AS "nearestStation",
    l.station_walk_minutes AS "stationWalkMinutes", l.base_price AS "basePrice", l.monthly_enabled AS "monthlyEnabled",
    l.monthly_price AS "monthlyPrice", l.updated_at AS "updatedAt"
  FROM listings l WHERE ${whereSql(conditions)}`;
}

const PLACES = new Map(BANGKOK_PLACES.filter((p) => p.slug !== 'bangkok').map((p) => [normalize(p.name), p]));

/** Rooms grouped by the neighbourhood guests see; names we don't know have no page, so they are left out. */
export function summarizeAreas(rows: AreaRow[]): AreaDto[] {
  const areas = new Map<string, AreaDto>();
  for (const r of rows) {
    const place = PLACES.get(normalize(displayArea(r)));
    if (!place) continue;
    const { slug, name, station, center } = place;
    const updatedAt = new Date(r.updatedAt).toISOString();
    const transit = transitOf(r.nearestStation, r.stationWalkMinutes);
    const a = areas.get(slug) ?? {
      slug,
      name,
      station,
      center,
      rooms: 0,
      priceFrom: r.basePrice,
      priceTo: r.basePrice,
      monthly: null,
      nearest: null,
      updatedAt,
    };
    areas.set(slug, {
      ...a,
      rooms: a.rooms + 1,
      priceFrom: Math.min(a.priceFrom, r.basePrice),
      priceTo: Math.max(a.priceTo, r.basePrice),
      monthly: r.monthlyEnabled
        ? { rooms: (a.monthly?.rooms ?? 0) + 1, priceFrom: Math.min(a.monthly?.priceFrom ?? Infinity, r.monthlyPrice) }
        : a.monthly,
      nearest: transit && transit.walkMinutes < (a.nearest?.walkMinutes ?? Infinity) ? transit : a.nearest,
      updatedAt: updatedAt > a.updatedAt ? updatedAt : a.updatedAt,
    });
  }
  return [...areas.values()].sort((a, b) => b.rooms - a.rooms || a.priceFrom - b.priceFrom);
}
