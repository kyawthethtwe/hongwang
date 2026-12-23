import type { MetadataRoute } from 'next';
import { absoluteUrl, SITE } from '@/lib/seo/site';

/** Crawlers may open every page; pages that must not be listed say so themselves (see `noindexHeaders`). */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/' }, ...(SITE.indexing && { sitemap: absoluteUrl('/sitemap.xml') }) };
}
