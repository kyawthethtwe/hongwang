import 'server-only';
import type { AreaDto, PlaceDto } from '@hongwang/shared';
import { cache } from 'react';
import { serverFetch } from '@/lib/api/server';

/** One fetch per request, shared by generateMetadata and the page. */
export const getAreas = cache(() => serverFetch<AreaDto[]>('/search/areas'));

/** The neighbourhoods with a page: all but the whole city. */
export const getPlaces = cache(async () => {
  const places = await serverFetch<PlaceDto[]>('/search/places', { query: { q: '' }, revalidate: 3600 });
  return places.filter((p) => p.slug !== 'bangkok');
});
