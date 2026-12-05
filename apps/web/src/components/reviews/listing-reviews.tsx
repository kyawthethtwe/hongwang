'use client';

import { GUEST_REVIEW_CATEGORIES, REVIEW_CATEGORY_LABELS } from '@hongwang/shared';
import { format, parseISO } from 'date-fns';
import { Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/feedback';
import { pluralize } from '@/lib/format';
import { useListingReviews } from '@/lib/queries/reviews';

/** Reviews on the listing page (design A2): rating, guests' reviews, "Show all". */
export function ListingReviews({ listingId, rating, count }: { listingId: string; rating: number | null; count: number }) {
  const reviews = useListingReviews(listingId);
  const has = count > 0 && rating !== null;
  const items = reviews.data?.pages.flatMap((p) => p.items) ?? [];
  const summary = reviews.data?.pages[0]?.summary;

  return (
    <section id="reviews" aria-labelledby="reviews-title" className="border-b border-line py-7">
      <h2 id="reviews-title" className="m-0 mb-2 flex items-center gap-2 text-xl font-semibold">
        <Star aria-hidden className="size-[18px] fill-ink text-ink" />
        {has ? `${rating.toFixed(2)} · ${pluralize(count, 'review')}` : 'No reviews yet'}
      </h2>
      {!has ? (
        <p className="m-0 max-w-[64ch] text-ink-2">Be one of the first guests to stay here. Guests review their stay after check-out.</p>
      ) : (
        <>
          {summary && Object.keys(summary.categories).length > 0 && (
            <ul className="m-0 mb-4 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-sm text-ink-2">
              {GUEST_REVIEW_CATEGORIES.filter((c) => summary.categories[c] !== undefined).map((c) => (
                <li key={c}>
                  {REVIEW_CATEGORY_LABELS[c]} <span className="font-semibold text-ink">{summary.categories[c]!.toFixed(1)}</span>
                </li>
              ))}
            </ul>
          )}
          {reviews.isLoading ? (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-5" aria-busy>
              <Skeleton className="h-32 rounded-[14px]" />
              <Skeleton className="h-32 rounded-[14px]" />
            </div>
          ) : reviews.isError ? (
            <p role="alert" className="m-0 text-ink-2">
              We couldn’t load the reviews.{' '}
              <Button variant="link" onClick={() => void reviews.refetch()}>
                Try again
              </Button>
            </p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-5">
              {items.map((r) => (
                <article key={r.id} className="rounded-[14px] bg-canvas p-[18px]">
                  <p className="m-0 font-semibold">{r.author.firstName}</p>
                  <p className="m-0 mb-2 text-[13px] text-muted">
                    {format(parseISO(`${r.stayedIn}-01`), 'MMMM yyyy')} · stayed {pluralize(r.nights, 'night')}
                  </p>
                  <p className="m-0">{r.text}</p>
                </article>
              ))}
            </div>
          )}
          {reviews.hasNextPage && (
            <Button variant="outline-dark" className="mt-[18px]" loading={reviews.isFetchingNextPage} onClick={() => void reviews.fetchNextPage()}>
              {items.length <= 6 ? `Show all ${pluralize(count, 'review')}` : 'Show more reviews'}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
