'use client';

import type { BookingDto } from '@hongwang/shared';
import { Star } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { guestRatingLabel, reviewCta } from './review-format';

/** The review line and button on a trip or reservation page. */
export function ReviewAction({ booking }: { booking: BookingDto }) {
  const cta = reviewCta(booking);
  if (!cta) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="m-0 text-ink-2">{cta.note}</p>
      {cta.action && (
        <Button asChild variant={cta.action.label.startsWith('Read') || cta.action.label === 'Edit review' ? 'outline' : 'primary'}>
          <Link href={cta.action.href}>{cta.action.label}</Link>
        </Button>
      )}
    </div>
  );
}

/** Published host ratings of a guest, for hosts. */
export function GuestRating({ rating }: { rating: BookingDto['guestRating'] }) {
  if (!rating) return null;
  return (
    <span className="inline-flex items-center gap-1 text-sm font-medium text-ink-2">
      <Star aria-hidden className="size-3.5 fill-ink text-ink" />
      {guestRatingLabel(rating)}
    </span>
  );
}
