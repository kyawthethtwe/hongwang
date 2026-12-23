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

describe('Google ownership code', () => {
  it('takes the code or the whole tag, and leaves it out when blank', () => {
    const code = (value?: string) => siteSettings({ GOOGLE_SITE_VERIFICATION: value }).googleVerification;
    expect(code('abc_123-X')).toBe('abc_123-X');
    expect(code('<meta name="google-site-verification" content="abc_123-X" />')).toBe('abc_123-X');
    expect(code(' ')).toBeUndefined();
    expect(code()).toBeUndefined();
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
