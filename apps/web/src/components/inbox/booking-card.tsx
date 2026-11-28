'use client';

import type { ThreadDto } from '@hongwang/shared';
import Link from 'next/link';
import { BOOKING_TONE } from '@/components/host/status-badge';
import { ListingImage, tintFor } from '@/components/listings/listing-image';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { bookingAction, bookingDates, bookingStatusLabel } from './inbox-format';

/** The listing and booking the conversation is about (design B3, right column). */
export function BookingCard({ thread, compact, className }: { thread: ThreadDto; compact?: boolean; className?: string }) {
  const action = bookingAction(thread);
  const b = thread.booking;
  if (compact) {
    return (
      <div className={cn('flex flex-wrap items-center justify-between gap-3 border-b border-line bg-canvas px-4 py-3 sm:px-6', className)}>
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-semibold">{thread.listing.title}</span>
          <span className="text-sm text-ink-2">{b ? `${bookingStatusLabel(thread)} · ${bookingDates(b)}` : 'No booking yet'}</span>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href={action.href}>{action.label}</Link>
        </Button>
      </div>
    );
  }
  return (
    <aside aria-label="Booking" className={cn('flex flex-col gap-3.5 p-5', className)}>
      <div className="relative h-[140px] overflow-hidden rounded-[12px]">
        <ListingImage src={thread.listing.photoUrl} alt="" sizes="300px" tint={tintFor(thread.listing.id)} label="" />
      </div>
      <h2 className="m-0 text-[17px] leading-snug font-semibold">{thread.listing.title}</h2>
      {b ? (
        <>
          <Badge tone={BOOKING_TONE[b.status]} className="self-start text-[13px]">
            {bookingStatusLabel(thread)}
          </Badge>
          <p className="m-0 text-ink-2">{bookingDates(b)}</p>
        </>
      ) : (
        <p className="m-0 text-ink-2">{thread.viewerRole === 'guest' ? 'You haven’t booked yet.' : 'No booking yet.'}</p>
      )}
      <Button asChild variant="outline-dark" block>
        <Link href={action.href}>{action.label}</Link>
      </Button>
    </aside>
  );
}
