import type { BookingDto } from '@hongwang/shared';
import { describe, expect, it } from 'vitest';
import { guestRatingLabel, reviewCta } from './review-format';

const b = (review: BookingDto['review'], viewerRole: BookingDto['viewerRole'] = 'guest') =>
  ({ id: 'b1', viewerRole, review, guest: { firstName: 'Daniel' }, host: { firstName: 'Ploy' } }) as unknown as BookingDto;
const open = { lastDay: '2026-12-15', open: true, mine: 'none', otherSubmitted: false } as const;

describe('reviewCta', () => {
  it('asks each side to review while the window is open', () => {
    expect(reviewCta(b(open))).toEqual({ note: 'Reviews close on Tue, Dec 15.', action: { label: 'Write a review', href: '/trips/b1/review' } });
    expect(reviewCta(b({ ...open, otherSubmitted: true }, 'host'))?.action).toEqual({ label: 'Review Daniel', href: '/host/reservations/b1/review' });
    expect(reviewCta(b({ ...open, otherSubmitted: true }, 'host'))?.note).toMatch(/^Daniel has reviewed you/);
    expect(reviewCta(b({ ...open, mine: 'draft' }))?.action?.label).toBe('Finish your review');
  });

  it('explains what happens after submitting, publishing and the close', () => {
    expect(reviewCta(b({ ...open, mine: 'submitted' }))?.note).toBe('Your review goes live when Ploy reviews you, or on Tue, Dec 15.');
    expect(reviewCta(b({ ...open, open: false, mine: 'published' }))?.action?.label).toBe('Read the reviews');
    expect(reviewCta(b({ ...open, open: false }))).toEqual({ note: 'Reviews closed on Tue, Dec 15.', action: null });
    expect(reviewCta(b(null))).toBeNull();
  });

  it('labels a guest rating for hosts', () => {
    expect(guestRatingLabel({ average: 4.833, count: 3 })).toBe('4.8 from 3 hosts');
  });
});
