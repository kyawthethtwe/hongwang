import { describe, expect, it } from 'vitest';
import { config } from '@/proxy';
import { noindexHeaders, siteSettings, UNLISTED_PATHS } from './site';

describe('siteSettings', () => {
  it('stays out of search until it is switched on', () => {
    expect(siteSettings({})).toEqual({ url: 'http://localhost:3000', indexing: false });
    expect(siteSettings({ SITE_URL: 'https://hongwang.example/' })).toEqual({ url: 'https://hongwang.example', indexing: false });
    expect(siteSettings({ SITE_URL: 'https://hongwang.example', SITE_INDEXING: 'on' }).indexing).toBe(true);
  });

  it('refuses to be listed without a public address', () => {
    expect(() => siteSettings({ SITE_INDEXING: 'on' })).toThrow('SITE_URL');
  });
});

describe('noindexHeaders', () => {
  it('covers every page while switched off, then only the unlisted ones', () => {
    expect(noindexHeaders(false).map((h) => h.source)).toEqual(['/:path*']);
    expect(noindexHeaders(true).map((h) => h.source)).toEqual(UNLISTED_PATHS);
  });

  it('covers every page that needs sign-in', () => {
    expect(UNLISTED_PATHS).toEqual(expect.arrayContaining(config.matcher));
  });
});
