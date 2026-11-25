import { expect, test } from '@playwright/test';

test('placeholder landing shows the live API status from the Worker', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('DO MORE.');
  await expect(page.getByRole('status')).toHaveText(/^API online · v\d+\.\d+\.\d+$/);
});

test('landing loads with no console errors (CSP violations are logged as errors)', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText(/^API online/);
  expect(errors).toEqual([]);
});

test('/api/health returns JSON through the same origin', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toMatch(/^application\/json/);
  expect(await res.json()).toMatchObject({ status: 'ok' });
});
