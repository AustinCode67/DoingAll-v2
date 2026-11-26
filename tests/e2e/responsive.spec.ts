import { expect, test, type Page } from '@playwright/test';
import { IS_DEV_SERVER, stubWarm, WIDTHS } from './helpers.ts';
import { GALLERY_PAGE, PUBLIC_PAGES } from './pages.ts';

const pages = IS_DEV_SERVER ? [...PUBLIC_PAGES, GALLERY_PAGE] : PUBLIC_PAGES;
const SCREENSHOT_DIR = `test-results/screenshots/${IS_DEV_SERVER ? 'dev' : 'preview'}`;

/** Visible controls smaller than 44x44 px. Links inside running text are exempt (WCAG 2.5.8 inline exception). */
function smallTargets(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [role="tab"]')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        if (r.width === 0 || r.height === 0 || s.visibility === 'hidden' || r.bottom <= 0) return false; // hidden or the off-screen skip link
        if (el.tagName === 'A' && s.display === 'inline') return false;
        return r.width < 44 || r.height < 44;
      })
      .map((el) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}" ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`),
  );
}

for (const p of pages) {
  for (const width of WIDTHS) {
    test(`${p.name} at ${width}px: no horizontal scroll${width <= 390 ? ', 44px touch targets' : ''}`, async ({ page }) => {
      await stubWarm(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(p.path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
      expect(scrollWidth, 'page is wider than the viewport').toBeLessThanOrEqual(innerWidth);

      if (width <= 390) expect(await smallTargets(page)).toEqual([]);

      await page.screenshot({ path: `${SCREENSHOT_DIR}/${p.name}-${width}.png`, fullPage: true });
    });
  }
}
