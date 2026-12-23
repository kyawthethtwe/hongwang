/** SITE_URL is the site's public address; SITE_INDEXING=on lets search engines list it. Set both to build and to run. */
export function siteSettings(env: Record<string, string | undefined>) {
  const url = new URL(env.SITE_URL || 'http://localhost:3000');
  const indexing = env.SITE_INDEXING === 'on';
  if (indexing && url.protocol !== 'https:') {
    throw new Error('SITE_INDEXING=on needs SITE_URL set to the public address, e.g. https://hongwang.example');
  }
  // Google Search Console's proof of ownership: its code, or the whole <meta> tag it offers to copy.
  const tag = env.GOOGLE_SITE_VERIFICATION?.trim();
  const googleVerification = tag?.match(/content="([^"]+)"/)?.[1] ?? (tag || undefined);
  return { url: url.origin, indexing, googleVerification };
}

export const SITE = siteSettings(process.env);

export const absoluteUrl = (path: string) => new URL(path, SITE.url).href;

/** Never listed. `src/proxy.ts` sends signed-out visitors to /login for all but the first four. */
export const UNLISTED_PATHS = [
  '/api/:path*',
  '/login',
  '/verify-email',
  '/reset-password',
  '/trips/:path*',
  '/saved/:path*',
  '/account/:path*',
  '/host/:path*',
  '/checkout/:path*',
  '/inbox/:path*',
  '/admin/:path*',
];

/** A noindex header, not robots.txt: a page that crawlers can't open can still be listed by its address. */
export const noindexHeaders = (indexing: boolean) =>
  (indexing ? UNLISTED_PATHS : ['/:path*']).map((source) => ({ source, headers: [{ key: 'X-Robots-Tag', value: 'noindex' }] }));
