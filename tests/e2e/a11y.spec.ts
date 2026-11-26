import { expect, test } from '@playwright/test';
import { expectNoSeriousA11yIssues, IS_DEV_SERVER, stubWarm } from './helpers.ts';
import { GALLERY_PAGE, PUBLIC_PAGES } from './pages.ts';

const pages = IS_DEV_SERVER ? [...PUBLIC_PAGES, GALLERY_PAGE] : PUBLIC_PAGES;

for (const p of pages) {
  test(`${p.name}: axe clean, one h1, landmarks, title and skip link`, async ({ page }, testInfo) => {
    await stubWarm(page);
    await page.goto(p.path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(p.h1);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page).toHaveTitle(p.title);
    await expect(page.getByRole('banner')).toHaveCount(1);
    await expect(page.getByRole('main')).toHaveCount(1);
    await expect(page.getByRole('contentinfo')).toHaveCount(1);

    await expectNoSeriousA11yIssues(page, testInfo, p.name);

    // The skip link is the first Tab stop and moves focus to the main content.
    await page.locator('body').focus();
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
  });
}

test('keyboard focus is clearly visible', async ({ page }) => {
  await stubWarm(page);
  await page.goto('/');
  await page.locator('body').focus();
  await page.keyboard.press('Tab'); // skip link
  await page.keyboard.press('Tab'); // logo link
  const focused = page.locator(':focus-visible');
  await expect(focused).toHaveCount(1);
  const outline = await focused.evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: Number.parseFloat(s.outlineWidth) };
  });
  expect(outline.style).not.toBe('none');
  expect(outline.width).toBeGreaterThanOrEqual(2);
});

test('login form: error summary takes focus and links to each field', async ({ page }, testInfo) => {
  await stubWarm(page);
  await page.goto('/login');
  await page.getByRole('main').getByRole('button', { name: 'Log in' }).click(); // no API call: client validation
  const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });
  await expect(summary).toBeFocused();
  await expect(summary.getByRole('link')).toHaveText(['Enter a valid email address.', 'Enter your password.']);
  await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('aria-invalid', 'true');
  await expectNoSeriousA11yIssues(page, testInfo, 'login-with-errors');
  await summary.getByRole('link', { name: 'Enter your password.' }).click();
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused();
});
