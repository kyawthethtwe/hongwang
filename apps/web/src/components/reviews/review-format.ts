import type { BookingDto } from '@hongwang/shared';
import { formatDay, pluralize } from '@/lib/format';

export type ReviewCta = { note: string; action: { label: string; href: string } | null };

/** What a completed stay offers about reviews, for its guest or host. */
export function reviewCta(b: Pick<BookingDto, 'id' | 'review' | 'viewerRole' | 'guest' | 'host'>): ReviewCta | null {
  const r = b.review;
  if (!r || b.viewerRole === 'admin') return null;
  const href = b.viewerRole === 'guest' ? `/trips/${b.id}/review` : `/host/reservations/${b.id}/review`;
  const other = b.viewerRole === 'guest' ? b.host.firstName : b.guest.firstName;
  const lastDay = formatDay(r.lastDay);
  if (r.mine === 'published') return { note: 'Reviews for this stay are live.', action: { label: 'Read the reviews', href } };
  if (r.open && r.mine === 'submitted') {
    return { note: `Your review goes live when ${other} reviews you, or on ${lastDay}.`, action: { label: 'Edit review', href } };
  }
  if (r.open) {
    const nudge = r.otherSubmitted ? `${other} has reviewed you. ` : '';
    return {
      note: `${nudge}Reviews close on ${lastDay}.`,
      action: { label: r.mine === 'draft' ? 'Finish your review' : b.viewerRole === 'guest' ? 'Write a review' : `Review ${other}`, href },
    };
  }
  return { note: `Reviews closed on ${lastDay}.`, action: r.otherSubmitted ? { label: 'Read the reviews', href } : null };
}

/** "★ 4.9 from 3 hosts" */
export const guestRatingLabel = (r: NonNullable<BookingDto['guestRating']>) => `${r.average.toFixed(1)} from ${pluralize(r.count, 'host')}`;
