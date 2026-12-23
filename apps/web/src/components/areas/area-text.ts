import type { AreaDto, PlaceDto } from '@hongwang/shared';
import { formatTHB, pluralize } from '@/lib/format';

export const areaPath = (slug: string) => `/bangkok/${slug}`;

/** "Rooms in Asok near BTS Asok" (the first station when it has two). */
export const areaHeading = (p: Pick<PlaceDto, 'name' | 'station'>) =>
  `Rooms in ${p.name}${p.station ? ` near ${p.station.split(', ')[0]}` : ''}`;

/** What someone looking for a room there asks first: how many, how much and how far from the train. */
export function areaSummary(a: AreaDto): string {
  const one = a.rooms === 1;
  const prices = a.priceFrom === a.priceTo ? formatTHB(a.priceFrom) : `${formatTHB(a.priceFrom)} to ${formatTHB(a.priceTo)}`;
  const parts = [`${a.name} has ${pluralize(a.rooms, 'room')} on Hongwang, at ${prices} a night.`];
  if (a.monthly) {
    const who = one ? 'You can also rent it' : `You can rent ${a.monthly.rooms === a.rooms ? 'them all' : `${a.monthly.rooms} of them`}`;
    parts.push(`${who} by the month, ${a.monthly.rooms > 1 ? 'from ' : 'at '}${formatTHB(a.monthly.priceFrom)}.`);
  }
  if (a.nearest) parts.push(`${one ? 'It is' : 'The closest is'} ${a.nearest.walkMinutes} min on foot from ${a.nearest.station}.`);
  return parts.join(' ');
}

/** The other areas, nearest first. Straight lines are close enough inside one city. */
export function byDistance<T extends Pick<AreaDto, 'slug' | 'center'>>(from: Pick<PlaceDto, 'slug' | 'center'>, areas: T[]): T[] {
  const d = ({ center }: T) => Math.hypot(center.lat - from.center.lat, center.lng - from.center.lng);
  return areas.filter((a) => a.slug !== from.slug).sort((a, b) => d(a) - d(b));
}
