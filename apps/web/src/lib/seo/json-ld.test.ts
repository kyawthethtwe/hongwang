import type { ListingDetailDto } from '@hongwang/shared';
import { describe, expect, it } from 'vitest';
import { breadcrumbJsonLd, HOME, roomJsonLd, siteJsonLd, toScript } from './json-ld';

const listing = {
  id: 'a1',
  title: 'Sunny studio near BTS Ari',
  description: 'Bright and quiet.',
  roomType: 'entire_place',
  propertyType: 'condo',
  area: 'Ari',
  location: { lat: 13.7816, lng: 100.5434 },
  rating: 4.8,
  reviewCount: 12,
  basePrice: 120_000,
  monthly: { price: 1_800_000 },
  maxGuests: 2,
  bedrooms: 1,
  beds: 1,
  bathrooms: 1.5,
  sizeSqm: 32,
  amenities: ['wifi', 'pool'],
  photos: [{ url: 'https://photos.example/1.jpg' }],
  checkInFrom: '14:00',
  checkOutBy: '11:00',
  houseRules: { pets: true },
  host: { name: 'Ploy S.' },
} as unknown as ListingDetailDto;

describe('roomJsonLd', () => {
  it('gives the room, its prices in baht and the approximate area', () => {
    expect(roomJsonLd(listing)).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'VacationRental',
      url: 'http://localhost:3000/rooms/a1',
      geo: { '@type': 'GeoCircle', geoRadius: 450 },
      makesOffer: [
        { priceSpecification: { price: 1200, priceCurrency: 'THB', unitCode: 'DAY' } },
        { priceSpecification: { price: 18_000, priceCurrency: 'THB', unitCode: 'MON' } },
      ],
      containsPlace: { occupancy: { value: 2 }, floorSize: { value: 32 } },
    });
  });

  it('never marks up the made-up reviews, and leaves the host out', () => {
    expect(JSON.stringify(roomJsonLd(listing))).not.toMatch(/rating|review|Ploy/i);
  });

  it('leaves out what it doesn’t know', () => {
    const json = JSON.stringify(roomJsonLd({ ...listing, monthly: null, sizeSqm: null }));
    expect(json).not.toMatch(/MON|floorSize/);
  });
});

describe('page facts', () => {
  it('numbers the page path from Home', () => {
    expect(breadcrumbJsonLd([HOME, { name: 'Help', path: '/help' }])).toMatchObject({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { position: 1, name: 'Home', item: 'http://localhost:3000/' },
        { position: 2, name: 'Help', item: 'http://localhost:3000/help' },
      ],
    });
  });

  it('names the site in English and Thai', () => {
    expect(toScript(siteJsonLd())).toContain('"name":"Hongwang","alternateName":"ห้องว่าง"');
  });

  it('can’t be closed early by host text', () => {
    const script = toScript({ description: '</script><script>alert(1)</script>' });
    expect(script).not.toContain('<');
    expect(JSON.parse(script)).toEqual({ description: '</script><script>alert(1)</script>' });
  });
});
