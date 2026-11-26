// Uses the real API and the Neon dev branch (4 calls to the 10/min AUTH_LIMITER per run).
import { expect, test } from '@playwright/test';
import { E2E_PASSWORD, e2eEmail, expectNoSeriousA11yIssues, trackSignedInUser } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const email = e2eEmail('auth');

test('register, log out, and log in again (with an unsafe ?next= ignored)', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.goto('/register');
  await page.getByLabel('Full name').fill('E2E Tester');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();

  // New accounts have no workspace yet, so they land on the picker.
  await expect(page).toHaveURL(/\/app$/, { timeout: 30_000 });
  await trackSignedInUser(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your workspaces');
  await expect(page.getByRole('heading', { name: 'No workspaces yet' })).toBeVisible();
  await expectNoSeriousA11yIssues(page, testInfo, 'workspace-picker');

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/$/);

  // An open-redirect attempt in ?next= must be ignored.
  await page.goto(`/login?next=${encodeURIComponent('//evil.example/steal')}`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(E2E_PASSWORD);
  const submit = page.getByRole('main').getByRole('button', { name: 'Log in' });
  await submit.click();
  await expect(page.getByRole('main').getByRole('button', { name: 'Signing in…' })).toBeVisible();
  await expect(page).toHaveURL(/^http:\/\/localhost:\d+\/app$/, { timeout: 30_000 });
});

test('wrong password and a taken email show clear form errors', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill('not the right password');
  await page.getByRole('main').getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Email or password is incorrect.' })).toBeFocused();

  await page.goto('/register');
  await page.getByLabel('Full name').fill('E2E Tester');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'An account with this email already exists.' })).toBeFocused();
});
