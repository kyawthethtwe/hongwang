import { PROPERTY_TYPE_LABELS, ROOM_TYPE_LABELS, type ListingDetailDto } from '@hongwang/shared';
import { formatTHB, pluralize } from '@/lib/format';

type Room = Pick<ListingDetailDto, 'roomType' | 'propertyType' | 'area' | 'transit' | 'maxGuests' | 'basePrice' | 'monthly'>;

/** One line of facts for search results and link previews. */
export function roomSummary(l: Room): string {
  const home = PROPERTY_TYPE_LABELS[l.propertyType].toLowerCase();
  const kind = l.roomType === 'entire_place' ? `Entire ${home}` : `${ROOM_TYPE_LABELS[l.roomType]} in ${/^[aeiou]/.test(home) ? 'an' : 'a'} ${home}`;
  const walk = l.transit ? `, ${l.transit.walkMinutes} min walk to ${l.transit.station}` : '';
  const month = l.monthly ? ` or ${formatTHB(l.monthly.price)} a month` : '';
  return `${kind} in ${l.area}, Bangkok${walk}. Sleeps ${pluralize(l.maxGuests, 'person', 'people')}. ${formatTHB(l.basePrice)} a night${month}.`;
}
