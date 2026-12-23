import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ toString: () => 'a=1' }),
  headers: () => Promise.resolve(new Headers({ 'x-forwarded-for': '198.51.100.1' })),
}));

let api: Server;
let seen: IncomingHttpHeaders;

beforeAll(async () => {
  api = createServer((req, res) => {
    seen = req.headers;
    res.setHeader('content-type', 'application/json').end('{}');
  });
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
  vi.stubEnv('API_INTERNAL_URL', `http://127.0.0.1:${(api.address() as AddressInfo).port}`);
});

afterAll(() => {
  vi.unstubAllEnvs();
  api.close();
});

it('tells the API who the visitor is, so rate limits count each one', async () => {
  const { serverFetch } = await import('./server');
  await serverFetch('/search');
  expect(seen).toMatchObject({ cookie: 'a=1', 'x-forwarded-for': '198.51.100.1' });
});

it('leaves the visitor out of cached calls, which everyone shares', async () => {
  const { serverFetch } = await import('./server');
  await serverFetch('/search/places', { revalidate: 3600 });
  expect(seen['x-forwarded-for']).toBeUndefined();
});
