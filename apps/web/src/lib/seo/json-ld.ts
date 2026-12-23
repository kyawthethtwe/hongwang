import {
  AMENITY_LABELS,
  PROPERTY_TYPE_LABELS,
  ROOM_TYPE_LABELS,
  toBaht,
  type ListingDetailDto,
  type ListingSummaryDto,
  type RoomType,
  type Satang,
} from '@hongwang/shared';
import type { BreadcrumbList, Graph, ItemList, Offer, Thing, VacationRental, WithContext } from 'schema-dts';
import { APPROXIMATE_RADIUS_M } from '@/components/map/approximate-radius';
import { absoluteUrl } from './site';

/** Facts about a page for search engines (schema.org). Only what the page itself shows. */

const withContext = <T extends Thing>(thing: T) => ({ '@context': 'https://schema.org', ...(thing as object) }) as WithContext<T>;

export interface Crumb {
  name: string;
  path: string;
}

export const HOME: Crumb = { name: 'Home', path: '/' };

export function siteJsonLd(): Graph {
  const url = absoluteUrl('/');
  const organization = { '@id': `${url}#organization` };
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${url}#website`, name: 'Hongwang', alternateName: 'ห้องว่าง', url, inLanguage: 'en', publisher: organization },
      { '@type': 'Organization', ...organization, name: 'Hongwang', url, logo: absoluteUrl('/icon.png') },
    ],
  };
}

export const breadcrumbJsonLd = (crumbs: Crumb[]) =>
  withContext<BreadcrumbList>({
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: absoluteUrl(c.path) })),
  });

export const roomListJsonLd = (name: string, rooms: Pick<ListingSummaryDto, 'id' | 'title'>[]) =>
  withContext<ItemList>({
    '@type': 'ItemList',
    name,
    numberOfItems: rooms.length,
    itemListElement: rooms.map((r, i) => ({ '@type': 'ListItem', position: i + 1, name: r.title, url: absoluteUrl(`/rooms/${r.id}`) })),
  });

/** Google's names for what you rent. */
const RENTED: Record<RoomType, string> = { entire_place: 'EntirePlace', private_room: 'PrivateRoom', shared_room: 'SharedRoom' };

const offer = (name: string, price: Satang, unitCode: 'DAY' | 'MON'): Offer => ({
  '@type': 'Offer',
  name,
  priceSpecification: { '@type': 'UnitPriceSpecification', price: toBaht(price), priceCurrency: 'THB', unitCode },
});

/**
 * A room: the approximate circle guests see, never the address. No reviews or stars: the demo ones
 * are made up, and Google forbids marking those up.
 */
export function roomJsonLd(l: ListingDetailDto) {
  const url = absoluteUrl(`/rooms/${l.id}`);
  return withContext<VacationRental>({
    '@type': 'VacationRental',
    '@id': url,
    url,
    identifier: l.id,
    name: l.title,
    description: l.description,
    additionalType: PROPERTY_TYPE_LABELS[l.propertyType],
    image: l.photos.map((p) => absoluteUrl(p.url)),
    address: { '@type': 'PostalAddress', addressLocality: l.area, addressRegion: 'Bangkok', addressCountry: 'TH' },
    geo: {
      '@type': 'GeoCircle',
      geoMidpoint: { '@type': 'GeoCoordinates', latitude: l.location.lat, longitude: l.location.lng },
      geoRadius: APPROXIMATE_RADIUS_M,
    },
    checkinTime: l.checkInFrom,
    checkoutTime: l.checkOutBy,
    petsAllowed: l.houseRules.pets,
    makesOffer: [
      offer(`${ROOM_TYPE_LABELS[l.roomType]}, per night`, l.basePrice, 'DAY'),
      ...(l.monthly ? [offer(`${ROOM_TYPE_LABELS[l.roomType]}, per month`, l.monthly.price, 'MON')] : []),
    ],
    containsPlace: {
      '@type': 'Accommodation',
      additionalType: RENTED[l.roomType],
      occupancy: { '@type': 'QuantitativeValue', value: l.maxGuests },
      numberOfBedrooms: l.bedrooms,
      numberOfBathroomsTotal: l.bathrooms,
      bed: { '@type': 'BedDetails', numberOfBeds: l.beds },
      ...(l.sizeSqm && { floorSize: { '@type': 'QuantitativeValue', value: l.sizeSqm, unitCode: 'MTK' } }),
      amenityFeature: l.amenities.map((a) => ({ '@type': 'LocationFeatureSpecification', name: AMENITY_LABELS[a], value: true })),
    },
  });
}

/** Host text could close the script tag early, so `<` is escaped. */
export const toScript = (data: object) => JSON.stringify(data).replaceAll('<', '\\u003c');
