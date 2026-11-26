import { expect, test } from '@playwright/test';
import { IS_DEV_SERVER, stubWarm } from './helpers.ts';

const ORBIT_RINGS = '[data-testid="orbit"] g';

const animatedRings = (page: import('@playwright/test').Page) =>
  page.locator(ORBIT_RINGS).evaluateAll((els) => els.filter((el) => getComputedStyle(el).animationName !== 'none').length);

test('orbit graphic animates normally', async ({ page }) => {
  await stubWarm(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/');
  expect(await animatedRings(page)).toBeGreaterThanOrEqual(3);
});

test('reduced motion: the orbit is frozen and nothing on the landing page animates', async ({ page }) => {
  await stubWarm(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('orbit')).toBeVisible();
  expect(await animatedRings(page)).toBe(0);
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
  expect(running).toBe(0);
});

test('landing downloads no workspace or form code, and warms the database at most once', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => requests.push(new URL(r.url()).pathname));
  let warms = 0;
  await page.route('**/api/warm', (route) => {
    warms += 1;
    return route.fulfill({ status: 204 });
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // Intent signals (hover/focus) must not download anything or warm twice.
  await page.getByRole('main').getByRole('button', { name: 'Try the live demo' }).hover();
  await page.getByRole('banner').getByRole('link', { name: 'Log in' }).hover();
  await page.getByRole('banner').getByRole('link', { name: 'Log in' }).focus();
  await page.waitForLoadState('networkidle');

  const lazyCode = requests.filter((p) => /WorkspaceRoute|LoginPage|RegisterPage|JoinPage|ComponentGallery|features\/(auth|workspace|dev)\//.test(p));
  expect(lazyCode).toEqual([]);
  expect(warms).toBe(1);

  // Client-side navigation to /login mounts another warming page: still throttled (4 minutes).
  await page.getByRole('banner').getByRole('link', { name: 'Log in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Log in');
  expect(warms).toBe(1);
});

for (const path of ['/', '/login']) {
  test(`no layout shift while ${path} loads`, async ({ page }) => {
    // `vite dev` injects each lazy chunk's CSS with JavaScript after the chunk runs, so a dev page
    // can paint once unstyled. Production builds load that CSS first: measure there.
    test.skip(IS_DEV_SERVER, 'Layout shift is measured against the production build (npm run preview).');
    await stubWarm(page);
    await page.addInitScript(() => {
      const w = window as unknown as { shifts: { value: number; what: string[] }[] };
      w.shifts = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; sources: { node?: Element; previousRect: DOMRect; currentRect: DOMRect }[] }[]) {
          if (entry.hadRecentInput) continue;
          const what = entry.sources.map((s) => `${s.node?.nodeName}.${String(s.node?.className).slice(0, 40)} y ${Math.round(s.previousRect.y)}->${Math.round(s.currentRect.y)}, h ${Math.round(s.previousRect.height)}->${Math.round(s.currentRect.height)}`);
          w.shifts.push({ value: entry.value, what });
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500); // let late shifts (fonts, lazy chunks) be reported
    const shifts = await page.evaluate(() => (window as unknown as { shifts: { value: number; what: string[] }[] }).shifts);
    const total = shifts.reduce((sum, s) => sum + s.value, 0);
    expect(total, `layout shifts: ${JSON.stringify(shifts)}`).toBeLessThan(0.01);
  });
}
