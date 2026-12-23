import type { AreaDto } from '@hongwang/shared';
import { describe, expect, it } from 'vitest';
import { areaHeading, areaSummary, byDistance } from './area-text';

const area = (over: Partial<AreaDto> = {}): AreaDto => ({
  slug: 'ari',
  name: 'Ari',
  station: 'BTS Ari',
  center: { lat: 13.78, lng: 100.54 },
  rooms: 3,
  priceFrom: 75_000,
  priceTo: 120_000,
  monthly: { rooms: 2, priceFrom: 1_500_000 },
  nearest: { station: 'BTS Ari', walkMinutes: 4 },
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...over,
});

describe('area text', () => {
  it('names the area and its first station', () => {
    expect(areaHeading({ name: 'Asok', station: 'BTS Asok, MRT Sukhumvit' })).toBe('Rooms in Asok near BTS Asok');
    expect(areaHeading({ name: 'Bangkok', station: null })).toBe('Rooms in Bangkok');
  });

  it('sums up several rooms', () => {
    expect(areaSummary(area())).toBe(
      'Ari has 3 rooms on Hongwang, at ฿750 to ฿1,200 a night. You can rent 2 of them by the month, from ฿15,000. The closest is 4 min on foot from BTS Ari.',
    );
    expect(areaSummary(area({ rooms: 2 }))).toContain('You can rent them all by the month, from ฿15,000.');
  });

  it('reads well for one room, and leaves out what it doesn’t know', () => {
    const one = { rooms: 1, priceTo: 75_000, monthly: { rooms: 1, priceFrom: 1_500_000 } };
    expect(areaSummary(area(one))).toBe(
      'Ari has 1 room on Hongwang, at ฿750 a night. You can also rent it by the month, at ฿15,000. It is 4 min on foot from BTS Ari.',
    );
    expect(areaSummary(area({ ...one, monthly: null, nearest: null }))).toBe('Ari has 1 room on Hongwang, at ฿750 a night.');
  });

  it('puts the nearest areas first and leaves itself out', () => {
    const areas = [area(), area({ slug: 'silom', center: { lat: 13.73, lng: 100.53 } }), area({ slug: 'sanam-pao', center: { lat: 13.77, lng: 100.54 } })];
    expect(byDistance(areas[0]!, areas).map((a) => a.slug)).toEqual(['sanam-pao', 'silom']);
  });
});
