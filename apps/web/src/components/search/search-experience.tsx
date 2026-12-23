'use client';

import type { ListingSummaryDto } from '@hongwang/shared';
import { List, MapIcon } from 'lucide-react';
import { useQueryStates } from 'nuqs';
import { useMemo, useState } from 'react';
import { SearchMap } from '@/components/map';
import { Button } from '@/components/ui/button';
import { formatDay, formatStay, pluralize } from '@/lib/format';
import { useSearchResults } from '@/lib/queries/search';
import { cn } from '@/lib/utils';
import { SearchBar } from './search-bar';
import {
  CLEARED_FILTERS,
  hasFilters,
  isMonthly,
  monthsOf,
  searchParsers,
  serializeSearch,
  stayOf,
  toApiSearchQuery,
} from './search-params';
import { SearchResults } from './search-results';
import { SearchToolbar } from './search-toolbar';

/**
 * The search experience on / and /search (design A1, E1 for monthly stays). All state lives in the
 * URL (nuqs); the first page is SSR-prefetched into the same TanStack Query key by the server page.
 */
export function SearchExperience() {
  const [state, setState] = useQueryStates(searchParsers, { history: 'push', scroll: false });
  const apiQuery = useMemo(() => toApiSearchQuery(state), [state]);
  const results = useSearchResults(apiQuery);
  const pages = results.data?.pages;
  const first = pages?.[0];
  const listings = useMemo(() => uniqueById(pages?.flatMap((p) => p.items) ?? []), [pages]);
  const total = first?.total ?? 0;
  const place = first?.place ?? null;
  const monthly = isMonthly(state);
  const stay = monthly ? null : stayOf(state);
  const months = monthly ? monthsOf(state.months) : null;
  const longerStays = monthly ? (first?.longerStays ?? null) : null;

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [moveSearch, setMoveSearch] = useState(true);
  const [showMap, setShowMap] = useState(false);

  // Re-fit the map only once results for a new place (or a cleared map box) have arrived.
  const [focusKey, setFocusKey] = useState('');
  const settledKey = `${place?.slug ?? 'all'}|${state.bbox ? 'box' : 'fit'}`;
  if (first && !results.isPlaceholderData && settledKey !== focusKey) setFocusKey(settledKey);

  const linkQuery = serializeSearch(state);
  const listingHref = (id: string) => `/rooms/${id}${linkQuery}`;

  const areaName = place && place.slug !== 'bangkok' ? place.name : null;
  const what = monthly ? 'Monthly stays' : 'Rooms';
  const heading = state.bbox ? (areaName ? `${what} near ${areaName}` : `${what} in this area`) : `${what} in ${areaName ?? 'Bangkok'}`;
  const summary = [
    results.isPending ? 'Searching…' : pluralize(total, monthly ? 'place' : 'stay'),
    stay ? formatStay(stay.checkIn, stay.checkOut) : null,
    monthly && state.moveIn ? `move in ${formatDay(state.moveIn)}` : null,
    months ? pluralize(months, 'month') : null,
    state.guests && state.guests > 0 ? pluralize(state.guests, 'guest') : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const empty = state.bbox
    ? {
        body: 'Try zooming out or moving the map.',
        action: { label: `Search all of ${areaName ?? 'Bangkok'}`, onClick: () => void setState({ bbox: null }) },
      }
    : hasFilters(state)
      ? { body: 'Try removing a filter.', action: { label: 'Clear filters', onClick: () => void setState(CLEARED_FILTERS) } }
      : stay
        ? {
            body: 'Nothing here is free for those dates. Try other dates.',
            action: { label: 'Clear dates', onClick: () => void setState({ checkIn: null, checkOut: null }) },
          }
        : monthly && (state.moveIn || months)
          ? {
              body: 'Nothing here is free for that move-in and length. Try another date or a different length.',
              action: { label: 'Any date and length', onClick: () => void setState({ moveIn: null, months: null }) },
            }
          : monthly
            ? { body: 'No places here take monthly stays yet. Try a nearby neighbourhood or nightly stays.' }
            : { body: 'No rooms are listed here yet. Try a nearby neighbourhood.' };

  return (
    <div className="flex flex-col">
      <section aria-label="Search" className="px-4 pt-5 sm:px-10">
        <SearchBar
          value={{
            place: state.place,
            checkIn: state.checkIn,
            checkOut: state.checkOut,
            guests: state.guests,
            stay: state.stay,
            moveIn: state.moveIn,
            months: state.months,
          }}
          placeLabel={place?.label ?? null}
          onSearch={(v) => {
            setSelectedId(null);
            void setState({ ...v, bbox: null });
          }}
          onModeChange={(stay) => {
            setSelectedId(null);
            // Prices and chips differ between modes, so filters start over.
            void setState({ ...CLEARED_FILTERS, stay: stay === 'monthly' ? 'monthly' : null });
          }}
        />
      </section>

      <SearchToolbar heading={heading} summary={summary} state={state} onChange={(patch) => void setState(patch)} />

      <main className="grid grid-cols-1 items-start gap-6 px-4 pt-4 pb-24 sm:px-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:pb-10 xl:grid-cols-[minmax(0,1fr)_480px]">
        <section aria-label="Results" className={cn('min-w-0', showMap && 'max-lg:hidden')}>
          {longerStays && months && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3">
              <p className="m-0 text-ink-2" role="status">
                {pluralize(longerStays.count, 'place')} {longerStays.count === 1 ? 'needs' : 'need'} a longer stay.
              </p>
              <Button variant="outline" size="sm" onClick={() => void setState({ months: longerStays.minMonths })}>
                Show stays of {pluralize(longerStays.minMonths, 'month')}
              </Button>
            </div>
          )}
          <SearchResults
            listings={listings}
            total={total}
            nights={stay?.nights ?? null}
            monthly={monthly}
            status={results.status}
            dimmed={results.isPlaceholderData}
            highlightedId={hoveredId ?? selectedId}
            onHover={setHoveredId}
            listingHref={listingHref}
            hasMore={!!results.hasNextPage}
            loadingMore={results.isFetchingNextPage}
            onMore={() => void results.fetchNextPage()}
            onRetry={() => void results.refetch()}
            empty={empty}
          />
        </section>

        <aside
          aria-label="Map of results"
          className={cn(
            'relative h-[680px] min-w-0 overflow-hidden rounded-panel border border-line-card bg-map lg:sticky lg:top-4 lg:h-[calc(100dvh-32px)] lg:max-h-[760px]',
            showMap ? 'max-lg:h-[calc(100dvh-160px)]' : 'max-lg:hidden',
          )}
        >
          <SearchMap
            listings={listings}
            highlightedId={hoveredId}
            selectedId={selectedId}
            onSelect={setSelectedId}
            bbox={state.bbox}
            fitBbox={place?.bbox ?? null}
            focusKey={focusKey}
            moveSearch={moveSearch}
            onMoveSearchChange={setMoveSearch}
            onSearchArea={(bbox) => void setState({ bbox }, { history: 'replace' })}
            listingHref={listingHref}
            monthly={monthly}
          />
        </aside>
      </main>

      <button
        type="button"
        aria-pressed={showMap}
        onClick={() => setShowMap((s) => !s)}
        className="fixed bottom-6 left-1/2 z-40 inline-flex min-h-12 -translate-x-1/2 cursor-pointer items-center gap-2 rounded-full border-0 bg-ink px-5 font-semibold text-white shadow-float lg:hidden"
      >
        {showMap ? <List aria-hidden className="size-[18px]" /> : <MapIcon aria-hidden className="size-[18px]" />}
        {showMap ? 'Show list' : 'Show map'}
      </button>
    </div>
  );
}

function uniqueById(items: ListingSummaryDto[]) {
  const seen = new Set<string>();
  return items.filter((l) => (seen.has(l.id) ? false : (seen.add(l.id), true)));
}
