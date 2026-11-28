import type { ThreadDto } from '@hongwang/shared';
import { describe, expect, it } from 'vitest';
import { bookingAction, bookingStatusLabel, listTime, maskHint, threadContext } from './inbox-format';

const thread = (over: Partial<ThreadDto> = {}): ThreadDto => ({
  id: 't1',
  viewerRole: 'guest',
  listing: { id: 'l1', title: 'Sunny studio near BTS Ari', area: 'Ari', photoUrl: null },
  other: { id: 'h1', firstName: 'Ploy', displayName: 'Ploy K.', initials: 'PK', avatarUrl: null, deleted: false },
  booking: { id: 'b1', ref: 'BK-7F3K2Q', status: 'confirmed', checkIn: '2026-12-12', checkOut: '2026-12-15', guests: 2, confirmedAt: '2026-12-10T07:30:00.000Z' },
  contactUnlocked: true,
  lastMessage: null,
  unreadCount: 0,
  otherLastReadAt: null,
  reported: false,
  createdAt: '2026-12-09T11:20:00.000Z',
  ...over,
});

describe('listTime', () => {
  const now = new Date(2026, 11, 10, 15, 0);
  it('shows the time today, the weekday this week, else the date', () => {
    expect(listTime(new Date(2026, 11, 10, 9, 5).toISOString(), now)).toBe('09:05');
    expect(listTime(new Date(2026, 11, 8, 9, 5).toISOString(), now)).toBe('Tue');
    expect(listTime(new Date(2026, 10, 2, 9, 5).toISOString(), now)).toBe('Nov 2');
  });
});

describe('thread context', () => {
  it('names the listing and the stay', () => {
    expect(threadContext(thread())).toBe('Sunny studio near BTS Ari · Dec 12 – 15');
    expect(threadContext(thread({ booking: null }))).toBe('Sunny studio near BTS Ari');
  });

  it('uses guest wording and points each side at its own page', () => {
    const requested = thread({ booking: { ...thread().booking!, status: 'requested', confirmedAt: null } });
    expect(bookingStatusLabel(requested)).toBe('Request sent');
    expect(bookingAction(requested)).toEqual({ href: '/trips/b1', label: 'View request' });
    expect(bookingAction(thread({ booking: { ...thread().booking!, status: 'payment_hold' } }))).toEqual({ href: '/checkout/b1', label: 'Pay to confirm' });
    expect(bookingAction(thread({ viewerRole: 'host' }))).toEqual({ href: '/host/reservations/b1', label: 'View reservation' });
    expect(bookingAction(thread({ booking: null }))).toEqual({ href: '/rooms/l1', label: 'View listing' });
  });

  it('explains masking until the booking is confirmed', () => {
    expect(maskHint(thread({ contactUnlocked: false }))).toMatch(/hidden until the booking is confirmed/);
    expect(maskHint(thread())).toMatch(/can be shared/);
  });
});
