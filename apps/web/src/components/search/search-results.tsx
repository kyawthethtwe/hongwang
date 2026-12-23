'use client';

import type { ListingSummaryDto } from '@hongwang/shared';
import { SearchX } from 'lucide-react';
import { useState } from 'react';
import { ListingCard, ListingCardSkeleton } from '@/components/listings/listing-card';
import { Button } from '@/components/ui/button';
import { Banner, EmptyState } from '@/components/ui/feedback';
import { Sign } from '@/components/ui/sign';
import { cn } from '@/lib/utils';

const grid = 'grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-5 gap-y-7';

export function SearchResults({
  listings,
  total,
  nights,
  monthly,
  status,
  dimmed,
  highlightedId,
  onHover,
  listingHref,
  hasMore,
  loadingMore,
  onMore,
  onRetry,
  empty,
}: {
  listings: ListingSummaryDto[];
  total: number;
  nights: number | null;
  monthly: boolean;
  status: 'pending' | 'error' | 'success';
  dimmed: boolean;
  highlightedId: string | null;
  onHover: (id: string | null) => void;
  listingHref: (id: string) => string;
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
  onRetry: () => void;
  /** `full`: every room is taken on the chosen dates, so the sign says so. */
  empty: { body: string; full?: boolean; action?: { label: string; onClick: () => void } };
}) {
  // Rooms that join the list (a filter, new dates, "Show more") fade in; the first ones don't.
  const ids = listings.map((l) => l.id);
  const [shown, setShown] = useState({ ids, added: new Set<string>() });
  if (ids.join() !== shown.ids.join()) setShown({ ids, added: new Set(ids.filter((id) => !shown.ids.includes(id))) });

  if (status === 'pending') {
    return (
      <div className={grid} role="status" aria-label="Loading rooms">
        {Array.from({ length: 6 }, (_, i) => (
          <ListingCardSkeleton key={i} />
        ))}
      </div>
    );
  }
  if (status === 'error' && listings.length === 0) {
    return (
      <Banner
        tone="danger"
        title="We couldn’t load rooms."
        action={
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        }
      >
        Check your connection and try again.
      </Banner>
    );
  }
  if (listings.length === 0) {
    return (
      <EmptyState
        icon={empty.full ? <Sign turned back={{ th: 'เต็ม', en: 'Full' }} /> : <SearchX aria-hidden className="size-8" />}
        title={empty.full ? 'Every room is booked' : 'No rooms match your search'}
        action={
          empty.action && (
            <Button variant="outline-dark" onClick={empty.action.onClick}>
              {empty.action.label}
            </Button>
          )
        }
      >
        {empty.body}
      </EmptyState>
    );
  }
  return (
    <div className="flex flex-col gap-8">
      <div className={cn(grid, nights && 'pt-3 gap-y-10')} aria-busy={dimmed || undefined} style={{ opacity: dimmed ? 0.55 : 1, transition: 'opacity 150ms' }}>
        {listings.map((l, i) => (
          <ListingCard
            key={l.id}
            listing={l}
            href={listingHref(l.id)}
            nights={nights}
            monthly={monthly}
            free={nights && !monthly ? true : null}
            active={l.id === highlightedId}
            onHoverChange={(h) => onHover(h ? l.id : null)}
            priority={i < 3}
            className={shown.added.has(l.id) ? 'animate-in fade-in-0 zoom-in-95 duration-300' : undefined}
          />
        ))}
      </div>
      <div className="flex flex-col items-center gap-2">
        <p className="m-0 text-sm text-muted">
          Showing {listings.length} of {total}
        </p>
        {hasMore && (
          <Button variant="outline-dark" onClick={onMore} loading={loadingMore}>
            Show more
          </Button>
        )}
      </div>
    </div>
  );
}
