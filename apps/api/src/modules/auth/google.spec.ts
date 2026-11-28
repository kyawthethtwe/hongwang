import { formatOauthState, googleNames, parseOauthState, pkceChallenge, resolveGoogleLink } from './google';
import { safeNextPath } from './request-meta';

describe('Google state cookie', () => {
  const state = 'abcdefghijklmnopqrstuvwx';
  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';

  it('round-trips state, verifier, mode and next', () => {
    const v = formatOauthState({ state, verifier, connect: true, next: '/account?section=security' });
    expect(parseOauthState(v)).toEqual({ state, verifier, connect: true, next: '/account?section=security' });
    expect(parseOauthState(formatOauthState({ state, verifier, connect: false, next: '/' }))).toEqual({ state, verifier, connect: false, next: '/' });
  });

  it('never yields an off-site next', () => {
    const v = `${state}.s.${verifier}.${Buffer.from('//evil.example').toString('base64url')}`;
    expect(parseOauthState(v)?.next).toBe('/');
  });

  const a20 = 'a'.repeat(20);
  it.each([
    undefined,
    '',
    `short.s.${verifier}.Lw`,
    `${a20}.x.${verifier}.Lw`,
    `${a20}.s.${verifier}`,
    `${a20}.s.${verifier}.Lw.extra`,
    // No verifier (pre-PKCE cookies), or one outside 43–128 characters.
    `${a20}.s.Lw`,
    `${a20}.s.${'v'.repeat(42)}.Lw`,
    `${a20}.s.${'v'.repeat(129)}.Lw`,
    `${a20}.s.${'v'.repeat(42)}~.Lw`,
  ])('rejects %p', (v) => expect(parseOauthState(v)).toBeNull());
});

describe('pkceChallenge', () => {
  it('matches the S256 example in RFC 7636, appendix B', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});

describe('safeNextPath', () => {
  it.each([
    ['/trips', '/trips'],
    ['/rooms/1?checkIn=2026-12-12', '/rooms/1?checkIn=2026-12-12'],
    ['//evil.com', '/'],
    ['/\\evil.com', '/'],
    ['https://evil.com', '/'],
    ['trips', '/'],
    [undefined, '/'],
    ['/a\nb', '/'],
  ])('%p -> %p', (input, out) => expect(safeNextPath(input)).toBe(out));
});

describe('resolveGoogleLink', () => {
  const verified = { email: 'ploy@example.com', emailVerified: true };
  const unverified = { email: 'ploy@example.com', emailVerified: false };
  const A = { id: 'user-a' };
  const B = { id: 'user-b' };

  it('signs in the account already linked to the Google id', () => {
    expect(resolveGoogleLink(verified, A, B)).toEqual({ action: 'signin', userId: 'user-a' });
  });

  it('links an existing account by verified email only', () => {
    expect(resolveGoogleLink(verified, null, B)).toEqual({ action: 'link', userId: 'user-b' });
    expect(resolveGoogleLink(unverified, null, B)).toEqual({ action: 'error', error: 'google_email_unverified' });
  });

  it('creates an account when nothing matches', () => {
    expect(resolveGoogleLink(unverified, null, null)).toEqual({ action: 'create' });
    expect(resolveGoogleLink({ email: null, emailVerified: false }, null, null)).toEqual({ action: 'error', error: 'google' });
  });

  it('connect mode links to the caller, unless the Google id belongs to someone else', () => {
    expect(resolveGoogleLink(verified, null, B, 'user-a')).toEqual({ action: 'link', userId: 'user-a' });
    expect(resolveGoogleLink(verified, A, null, 'user-a')).toEqual({ action: 'signin', userId: 'user-a' });
    expect(resolveGoogleLink(verified, B, null, 'user-a')).toEqual({ action: 'error', error: 'google_in_use' });
  });
});

describe('googleNames', () => {
  it('prefers given/family name, then full name, then the email', () => {
    expect(googleNames({ givenName: 'Ploy', familyName: 'Kittisak', name: null, email: null })).toEqual({ firstName: 'Ploy', lastName: 'Kittisak' });
    expect(googleNames({ givenName: null, familyName: null, name: 'Krit Wongsa', email: null })).toEqual({ firstName: 'Krit', lastName: '' });
    expect(googleNames({ givenName: null, familyName: null, name: null, email: 'nok@example.com' })).toEqual({ firstName: 'nok', lastName: '' });
  });
});
