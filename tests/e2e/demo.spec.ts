// Uses the real API and the Neon dev branch. One demo start per run (DEMO_LIMITER is 3/min per IP).
import { expect, test } from '@playwright/test';
import { expectNoSeriousA11yIssues, trackSignedInUser } from './helpers.ts';

test('"Try the live demo" opens a seeded demo workspace; reset and log out work', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.goto('/');
  const cta = page.getByRole('main').getByRole('button', { name: 'Try the live demo' });
  await cta.click();
  await expect(page).toHaveURL(/\/app\/w\/[0-9a-f-]{36}$/, { timeout: 30_000 });
  const user = await trackSignedInUser(page);
  expect(user.isDemo).toBe(true);

  await expect(page.getByRole('heading', { level: 1 })).not.toBeEmpty();
  await expect(page.getByRole('region', { name: 'Demo notice' })).toContainText('resets automatically within 24 hours');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expectNoSeriousA11yIssues(page, testInfo, 'demo-workspace');

  // Confirm dialog: opens, is accessible, Cancel returns focus to the opener.
  const reset = page.getByRole('button', { name: 'Reset demo' });
  await reset.click();
  const dialog = page.getByRole('dialog', { name: 'Reset the demo workspace?' });
  await expect(dialog).toBeVisible();
  await expectNoSeriousA11yIssues(page, testInfo, 'demo-reset-dialog');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(reset).toBeFocused();

  // Reset for real.
  const before = page.url();
  await reset.click();
  await dialog.getByRole('button', { name: 'Reset demo' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'The demo has been reset.' })).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/app\/w\/[0-9a-f-]{36}$/);
  expect(page.url()).not.toBe(before);

  // Log out: back to the landing page, and /app now asks to log in.
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/app');
  await expect(page).toHaveURL(/\/login\?next=%2Fapp$/);
});
