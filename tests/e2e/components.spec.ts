// Keyboard behaviour of the shared components, on the dev-only gallery (/__components).
import { expect, test } from '@playwright/test';
import { IS_DEV_SERVER, stubWarm } from './helpers.ts';

test.skip(!IS_DEV_SERVER, 'The component gallery only exists in `vite dev`.');

test.beforeEach(async ({ page }) => {
  await stubWarm(page);
  await page.goto('/__components');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Component gallery');
});

test('dialog: opens by keyboard, traps Tab, closes with Escape, returns focus', async ({ page }) => {
  const opener = page.getByRole('button', { name: 'Open dialog' });
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit customer' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Close dialog' })).toBeFocused(); // showModal focuses the first control

  for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(key);
    expect(await dialog.evaluate((d) => d.contains(document.activeElement)), `focus left the dialog after ${key}`).toBe(true);
  }

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('confirm dialog: Cancel and the close button return focus to the opener', async ({ page }) => {
  const opener = page.getByRole('button', { name: 'Delete customer' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Delete Lumen Studio?' });
  await expect(dialog).toContainText('deleted permanently');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

test('toasts: success is announced politely, errors assertively, and can be dismissed', async ({ page }) => {
  await page.getByRole('button', { name: 'Show success toast' }).click();
  const polite = page.getByRole('status').filter({ hasText: 'Customer saved.' });
  await expect(polite).toHaveAttribute('aria-live', 'polite');

  await page.getByRole('button', { name: 'Show error toast' }).click();
  const assertive = page.getByRole('alert').filter({ hasText: 'Could not save.' });
  await expect(assertive).toHaveAttribute('aria-live', 'assertive');

  await assertive.getByRole('button', { name: 'Dismiss notification' }).click();
  await expect(page.getByText('Could not save. Please try again.')).toBeHidden();
});

test('tabs: arrow keys, Home and End move selection; only the selected tab is a Tab stop', async ({ page }) => {
  const tablist = page.getByRole('tablist', { name: 'Customer details' });
  const tab = (name: string) => tablist.getByRole('tab', { name });
  await tab('Overview').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tab('Notes')).toBeFocused();
  await expect(tab('Notes')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toContainText('Prefers email');
  await page.keyboard.press('End');
  await expect(tab('Tasks')).toBeFocused();
  await page.keyboard.press('ArrowRight'); // wraps
  await expect(tab('Overview')).toBeFocused();
  await page.keyboard.press('ArrowLeft'); // wraps back
  await expect(tab('Tasks')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(tab('Overview')).toHaveAttribute('aria-selected', 'true');
  await expect(tablist.locator('[tabindex="0"]')).toHaveCount(1);
});

test('pagination: Previous is disabled on page 1, Next moves on and is announced', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Customer pages' });
  await expect(nav.getByRole('button', { name: /Previous/ })).toHaveAttribute('aria-disabled', 'true');
  await nav.getByRole('button', { name: /Next/ }).click();
  await expect(nav.getByText('Page 2 of 5')).toBeVisible();
});

test('loading button keeps focus and shows its progress text', async ({ page }) => {
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await save.focus();
  await page.keyboard.press('Enter');
  const busy = page.getByRole('button', { name: 'Saving…' });
  await expect(busy).toBeFocused();
  await expect(busy).toHaveAttribute('aria-busy', 'true');
});
