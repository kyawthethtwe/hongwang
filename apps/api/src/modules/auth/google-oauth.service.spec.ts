import type { Env } from '../../config/env';
import { pkceChallenge } from './google';
import { GoogleOAuthService } from './google-oauth.service';

const env = { GOOGLE_CLIENT_ID: 'client-1', GOOGLE_CLIENT_SECRET: 'secret-1', WEB_ORIGIN: 'http://localhost:3000/' } as Env;
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('GoogleOAuthService (PKCE)', () => {
  const service = new GoogleOAuthService(env);
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });
  afterEach(() => fetchMock.mockRestore());

  it('sends the S256 challenge, never the verifier, in the authorize URL', () => {
    const url = new URL(service.authorizeUrl('state-1', VERIFIER));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'client-1',
      redirect_uri: 'http://localhost:3000/api/auth/google/callback',
      state: 'state-1',
      code_challenge: pkceChallenge(VERIFIER),
      code_challenge_method: 'S256',
    });
    expect(url.toString()).not.toContain(VERIFIER);
  });

  it('sends the verifier with the code exchange and maps the profile', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ access_token: 'at-1' }))
      .mockResolvedValueOnce(json({ sub: 'g-1', email: ' Ploy@Example.com ', email_verified: true, given_name: 'Ploy' }));

    const profile = await service.fetchProfile('code-1', VERIFIER);

    const [tokenUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(tokenUrl).toBe('https://oauth2.googleapis.com/token');
    const body = new URLSearchParams(init.body as URLSearchParams);
    expect(Object.fromEntries(body)).toMatchObject({ code: 'code-1', code_verifier: VERIFIER, grant_type: 'authorization_code' });
    expect(profile).toMatchObject({ sub: 'g-1', email: 'ploy@example.com', emailVerified: true, givenName: 'Ploy' });
  });

  it('throws when Google refuses the exchange (a wrong verifier is invalid_grant)', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'invalid_grant' }, 400));
    await expect(service.fetchProfile('code-1', VERIFIER)).rejects.toThrow('Google token exchange failed (400)');
  });
});
