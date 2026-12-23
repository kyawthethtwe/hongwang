import type { NextConfig } from 'next';
import { securityHeaders } from './src/lib/security-headers';
import { noindexHeaders, SITE } from './src/lib/seo/site';

const API_URL = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

// The API's local uploads by default; the photo storage's address on a hosted site.
const storageOrigins = (process.env.STORAGE_ORIGINS ?? 'http://localhost:4000').split(/\s+/).filter(Boolean);

const photoHosts = storageOrigins.map((o) => new URL(o)).filter((u) => u.protocol === 'https:').map((u) => u.hostname);

const headers = securityHeaders({
  dev: process.env.NODE_ENV !== 'production',
  mapStyleUrl: process.env.NEXT_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/positron',
  storageOrigins,
});

const nextConfig: NextConfig = {
  transpilePackages: ['@hongwang/shared'],
  // For the browser: which photos Next may resize (components/listings/listing-image.tsx).
  env: { PHOTO_HOSTS: photoHosts.join(' ') },
  // The browser only talks to this origin; /api/* is proxied to the NestJS API, so the
  // httpOnly session cookies are first-party.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_URL}/api/:path*` }];
  },
  // Every page except /api/*, whose responses carry the API's own headers (apps/api, helmet).
  async headers() {
    return [{ source: '/((?!api/).*)', headers }, ...noindexHeaders(SITE.indexing)];
  },
  images: {
    // Next 16 won't optimize images from private IPs; dev serves uploads from localhost:4000.
    dangerouslyAllowLocalIP: process.env.NODE_ENV === 'development',
    remotePatterns: [
      { protocol: 'http', hostname: 'localhost', port: '4000', pathname: '/uploads/**' },
      { protocol: 'http', hostname: 'localhost', port: '9000' },
      ...photoHosts.map((hostname) => ({ protocol: 'https' as const, hostname })),
      { protocol: 'https', hostname: 'images.unsplash.com' },
    ],
  },
};

export default nextConfig;
