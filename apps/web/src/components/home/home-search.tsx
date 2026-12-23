'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { SearchBar, type SearchBarValue } from '@/components/search/search-bar';
import { serializeSearch } from '@/components/search/search-params';

const EMPTY: SearchBarValue = { place: null, checkIn: null, checkOut: null, guests: null, stay: null, moveIn: null, months: null };

/** The search bar on the home page: nothing happens until Search, which opens /search. */
export function HomeSearch() {
  const router = useRouter();
  const [value, setValue] = useState(EMPTY);
  return (
    <SearchBar
      value={value}
      placeLabel={null}
      onSearch={(v) => router.push(`/search${serializeSearch(v)}`)}
      onModeChange={(stay) => setValue({ ...EMPTY, stay: stay === 'monthly' ? 'monthly' : null })}
    />
  );
}
