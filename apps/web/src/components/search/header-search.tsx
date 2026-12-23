'use client';

import { Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQueryStates } from 'nuqs';
import { usePlaceLabel } from '@/lib/queries/search';
import { searchParsers, searchSummary, serializeSearch } from './search-params';

/** The small search bar in a room page's header (design A2): the search in the URL, as a link back to it. */
export function HeaderSearch() {
  return /^\/rooms\/[^/]+$/.test(usePathname()) ? <SearchPill /> : null;
}

function placeFromSlug(slug: string) {
  const name = slug.replaceAll('-', ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());
  return name === 'Bangkok' ? 'Bangkok, Thailand' : `${name}, Bangkok`;
}

function SearchPill() {
  const [search] = useQueryStates(searchParsers);
  const label = usePlaceLabel(search.place).data;
  // Until the places load, the slug says the same: 'saphan-khwai' -> "Saphan Khwai, Bangkok".
  const place = label === undefined && search.place ? placeFromSlug(search.place) : label;
  const parts = searchSummary(search, place ?? 'Bangkok');
  return (
    <Link
      href={`/search${serializeSearch(search)}`}
      aria-label={`Change your search: ${parts.join(', ')}`}
      className="order-last flex min-h-11 w-full min-w-0 items-center justify-between gap-2.5 rounded-card border border-line-strong py-1 pr-1.5 pl-4.5 text-sm font-medium text-ink no-underline hover:bg-subtle hover:text-ink xl:order-none xl:w-auto"
    >
      <span className="truncate">{parts.join(' · ')}</span>
      <span aria-hidden className="inline-flex size-8 shrink-0 items-center justify-center rounded-[7px] bg-brand text-white">
        <Search className="size-4" />
      </span>
    </Link>
  );
}
