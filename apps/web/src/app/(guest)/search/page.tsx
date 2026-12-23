import type { Metadata } from 'next';
import { SearchPage, type SearchParamsPromise } from '@/components/search/search-page';
import { pageMetadata } from '@/lib/seo/metadata';

/** Only the plain search is listed: dates and filters make endless versions of it. Areas have their own pages. */
export async function generateMetadata({ searchParams }: { searchParams: SearchParamsPromise }): Promise<Metadata> {
  return pageMetadata({
    title: 'Search rooms in Bangkok',
    description: 'Search rooms in Bangkok on a map, by dates, price and distance to the BTS or MRT, for a night or by the month.',
    path: '/search',
    listed: Object.keys(await searchParams).length === 0,
  });
}

export default function SearchRoute({ searchParams }: { searchParams: SearchParamsPromise }) {
  return <SearchPage searchParams={searchParams} />;
}
