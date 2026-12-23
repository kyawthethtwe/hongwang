import type { AreaDto, SitemapRoomDto } from '@hongwang/shared';
import type { MetadataRoute } from 'next';
import { areaPath } from '@/components/areas/area-text';
import { serverFetch } from '@/lib/api/server';
import { absoluteUrl } from '@/lib/seo/site';

const PAGES = ['/', '/search', '/help', '/terms', '/privacy'];

/** Fails when the API does: an error makes search engines try again, a short list makes them drop rooms. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [areas, rooms] = await Promise.all([
    serverFetch<AreaDto[]>('/search/areas'),
    serverFetch<SitemapRoomDto[]>('/search/sitemap'),
  ]);
  return [
    ...PAGES.map((path) => ({ url: absoluteUrl(path) })),
    ...areas.map((a) => ({ url: absoluteUrl(areaPath(a.slug)), lastModified: a.updatedAt })),
    ...rooms.map((r) => ({ url: absoluteUrl(`/rooms/${r.id}`), lastModified: r.updatedAt })),
  ];
}
