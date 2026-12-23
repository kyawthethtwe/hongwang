import type { ListingSummaryDto, Satang } from '@hongwang/shared';
import Supercluster from 'supercluster';

/** Pins closer than this on screen become one tag. */
const RADIUS_PX = 120;
/** From here on every room has its own pin. */
export const LAST_GROUP_ZOOM = 15;

type RoomProps = { listing: ListingSummaryDto; from: Satang };
type GroupProps = { from: Satang };

export type PinIndex = Supercluster<RoomProps, GroupProps>;

export type MapPin =
  | { kind: 'room'; listing: ListingSummaryDto; lng: number; lat: number }
  | { kind: 'group'; id: number; rooms: number; from: Satang; listingIds: string[]; lng: number; lat: number };

export function indexPins(listings: ListingSummaryDto[], priceOf: (l: ListingSummaryDto) => Satang): PinIndex {
  return new Supercluster<RoomProps, GroupProps>({
    radius: RADIUS_PX,
    maxZoom: LAST_GROUP_ZOOM,
    map: ({ from }) => ({ from }),
    reduce: (acc, p) => {
      acc.from = Math.min(acc.from, p.from);
    },
  }).load(
    listings.map((listing) => ({
      type: 'Feature',
      properties: { listing, from: priceOf(listing) },
      geometry: { type: 'Point', coordinates: [listing.location.lng, listing.location.lat] },
    })),
  );
}

/** Every tag to draw at this zoom, on screen or not (a search returns at most a page of rooms). */
export function pinsAt(index: PinIndex, zoom: number): MapPin[] {
  return index.getClusters([-180, -85, 180, 85], Math.round(zoom)).map((f): MapPin => {
    const [lng, lat] = f.geometry.coordinates as [number, number];
    const p = f.properties;
    if (!('cluster' in p)) return { kind: 'room', listing: p.listing, lng, lat };
    const listingIds = index.getLeaves(p.cluster_id, Infinity).map((l) => l.properties.listing.id);
    return { kind: 'group', id: p.cluster_id, rooms: p.point_count, from: p.from, listingIds, lng, lat };
  });
}
