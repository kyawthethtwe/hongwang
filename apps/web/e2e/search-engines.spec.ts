import type { AreaDto } from '@hongwang/shared';
import { expect, test } from '@playwright/test';
import { api } from './helpers';

/** What a search engine reads: the sitemap, an area page, a room page, and what must stay unlisted. */
test('public pages describe themselves, and filtered searches stay out of search', async ({ page, request }) => {
  const [area] = await api<AreaDto[]>(request, '/search/areas');
  const facts = async () =>
    (await page.locator('script[type="application/ld+json"]').allTextContents()).map((t) => JSON.parse(t) as { '@type'?: string });
  const canonical = page.locator('link[rel="canonical"]');
  const noindex = page.locator('meta[name="robots"][content*="noindex"]');

  await page.goto('/');
  await page.getByRole('link', { name: new RegExp(`^${area!.name}`) }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`Rooms in ${area!.name}`);
  await expect(canonical).toHaveAttribute('href', new RegExp(`/bangkok/${area!.slug}$`));
  await page.reload();
  expect((await facts()).map((f) => f['@type'])).toEqual(expect.arrayContaining(['BreadcrumbList', 'ItemList']));

  const room = await page.locator('a[href^="/rooms/"]').first().getAttribute('href');
  await page.goto(`${room}?guests=2`);
  await expect(canonical).toHaveAttribute('href', new RegExp(`${room}$`));
  expect((await facts()).map((f) => f['@type'])).toContain('VacationRental');

  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain(`/bangkok/${area!.slug}</loc>`);
  expect(sitemap).toContain(`${room}</loc>`);

  await page.goto(`/search?place=${area!.slug}`);
  await expect(noindex).toHaveCount(1);
  expect((await request.get('/login')).headers()['x-robots-tag']).toBe('noindex');
});
