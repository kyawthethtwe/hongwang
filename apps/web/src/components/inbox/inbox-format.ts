import { BOOKING_STATUS_LABELS, type ThreadDto } from '@hongwang/shared';
import { differenceInCalendarDays, format, isSameDay, isSameYear, parseISO } from 'date-fns';
import { formatStay, formatStayShort, pluralize } from '@/lib/format';

/** Thread list time: '14:30' today, 'Thu' this week, 'Nov 2' this year, else 'Nov 2, 2025'. */
export function listTime(iso: string, now = new Date()): string {
  const d = parseISO(iso);
  if (isSameDay(d, now)) return format(d, 'HH:mm');
  if (differenceInCalendarDays(now, d) < 7) return format(d, 'EEE');
  return format(d, isSameYear(d, now) ? 'MMM d' : 'MMM d, yyyy');
}

/** 'Wed, Dec 9, 18:20' */
export const messageTime = (iso: string) => format(parseISO(iso), 'EEE, MMM d, HH:mm');

/** 'Sunny studio near BTS Ari · Dec 12 – 15' */
export function threadContext(t: ThreadDto): string {
  return t.booking ? `${t.listing.title} · ${formatStayShort(t.booking.checkIn, t.booking.checkOut)}` : t.listing.title;
}

/** 'Sat, Dec 12 – Tue, Dec 15 · 2 guests' */
export const bookingDates = (b: NonNullable<ThreadDto['booking']>) => `${formatStay(b.checkIn, b.checkOut)} · ${pluralize(b.guests, 'guest')}`;

/** Guest wording ("Request sent") where it differs. */
export function bookingStatusLabel(t: ThreadDto): string {
  const s = t.booking!.status;
  if (t.viewerRole === 'guest' && s === 'requested') return 'Request sent';
  if (t.viewerRole === 'guest' && s === 'payment_hold') return 'Waiting for your payment';
  return BOOKING_STATUS_LABELS[s];
}

/** The context card's button. */
export function bookingAction(t: ThreadDto): { href: string; label: string } {
  const b = t.booking;
  if (t.viewerRole === 'host') return b ? { href: `/host/reservations/${b.id}`, label: 'View reservation' } : { href: `/rooms/${t.listing.id}`, label: 'View listing' };
  if (!b) return { href: `/rooms/${t.listing.id}`, label: 'View listing' };
  if (b.status === 'payment_hold') return { href: `/checkout/${b.id}`, label: 'Pay to confirm' };
  return { href: `/trips/${b.id}`, label: b.status === 'requested' ? 'View request' : 'View trip' };
}

export const maskHint = (t: ThreadDto) =>
  t.contactUnlocked
    ? 'The booking is confirmed, so phone numbers and LINE IDs can be shared.'
    : 'Phone numbers, emails and LINE IDs are hidden until the booking is confirmed.';
