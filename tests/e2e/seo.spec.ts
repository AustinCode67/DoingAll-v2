// SEO and link-preview basics (brief, section 10): static tags in index.html with absolute
// production URLs, og-image.png, robots.txt, sitemap.xml and the web manifest.
import { expect, test } from '@playwright/test';
import { IS_DEV_SERVER } from './helpers.ts';

const SITE = 'https://doingall.austinyap0321.workers.dev';

test('index.html carries static SEO, Open Graph and Twitter tags with absolute production URLs', async ({ request }) => {
  // Fetch the raw HTML (no JavaScript runs): link-preview bots do exactly this.
  const res = await request.get('/');
  expect(res.status()).toBe(200);
  const html = await res.text();
  const meta = (attr: 'name' | 'property', key: string) => new RegExp(`<meta[^>]*${attr}="${key}"[^>]*content="([^"]*)"`).exec(html)?.[1];

  expect(/<title>([^<]*)<\/title>/.exec(html)?.[1]).toBe('DoingAll | AI-Powered Business Management');
  expect(meta('name', 'description')).toMatch(/^DO MORE\. MANAGE LESS\. DoingAll is/);
  expect(/<link[^>]*rel="canonical"[^>]*href="([^"]*)"/.exec(html)?.[1]).toBe(`${SITE}/`);
  expect(/<link[^>]*rel="manifest"[^>]*href="([^"]*)"/.exec(html)?.[1]).toBe('/site.webmanifest');

  expect(meta('property', 'og:type')).toBe('website');
  expect(meta('property', 'og:title')).toBe('DoingAll | AI-Powered Business Management');
  expect(meta('property', 'og:url')).toBe(`${SITE}/`);
  expect(meta('property', 'og:image')).toBe(`${SITE}/og-image.png`);
  expect(meta('property', 'og:image:width')).toBe('1200');
  expect(meta('property', 'og:image:height')).toBe('630');
  expect(meta('property', 'og:image:alt')).toBeTruthy();
  expect(meta('name', 'twitter:card')).toBe('summary_large_image');
  expect(meta('name', 'twitter:image')).toBe(`${SITE}/og-image.png`);
  // Every URL in a social tag is absolute https.
  for (const key of ['og:url', 'og:image', 'twitter:image']) expect(meta(key.startsWith('og') ? 'property' : 'name', key)).toMatch(/^https:\/\//);
});

test('og-image.png is a 1200x630 PNG under 300 KB', async ({ request }) => {
  const res = await request.get('/og-image.png');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/png');
  const body = await res.body();
  expect(body.length).toBeLessThan(300_000);
  // PNG header: 8-byte signature, then the IHDR chunk with width and height.
  expect(body.subarray(1, 4).toString('ascii')).toBe('PNG');
  expect(body.readUInt32BE(16)).toBe(1200);
  expect(body.readUInt32BE(20)).toBe(630);
});

test('robots.txt keeps the workspace and API out and points at the sitemap', async ({ request }) => {
  const res = await request.get('/robots.txt');
  expect(res.status()).toBe(200);
  const text = await res.text();
  expect(text).toContain('Disallow: /app/');
  expect(text).toContain('Disallow: /api/');
  expect(text).toContain(`Sitemap: ${SITE}/sitemap.xml`);
});

test('sitemap.xml lists public pages only', async ({ request }) => {
  const res = await request.get('/sitemap.xml');
  expect(res.status()).toBe(200);
  const xml = await res.text();
  const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(urls).toEqual([`${SITE}/`, `${SITE}/login`, `${SITE}/register`]);
});

test('site.webmanifest is valid JSON with the app name, colours and an icon that exists', async ({ request }) => {
  const res = await request.get('/site.webmanifest');
  expect(res.status()).toBe(200);
  const manifest = (await res.json()) as { name: string; start_url: string; theme_color: string; icons: { src: string }[] };
  expect(manifest).toMatchObject({ name: 'DoingAll', start_url: '/', theme_color: '#090e1b' });
  for (const icon of manifest.icons) expect((await request.get(icon.src)).status()).toBe(200);
});

test('public pages are indexable: no robots meta tag', async ({ page }) => {
  await page.route('**/api/warm', (route) => route.fulfill({ status: 204 }));
  for (const path of ['/', '/login', '/register']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  }
});

test('the workspace is served with X-Robots-Tag: noindex', async ({ request }) => {
  // public/_headers is applied by the production build (npm run preview), not by `vite dev`.
  test.skip(IS_DEV_SERVER, 'Static headers are checked against the production build (npm run preview).');
  const res = await request.get('/app/');
  expect(res.headers()['x-robots-tag']).toBe('noindex, nofollow');
});
