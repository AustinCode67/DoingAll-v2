import { expect, test } from '@playwright/test';

test('landing renders the hero, both calls to action and the account link', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Plan work in minutes');
  await expect(page.getByRole('main').getByRole('button', { name: 'Try the live demo' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Create your workspace' })).toHaveAttribute('href', '/register');
});

for (const path of ['/', '/login', '/register', '/join']) {
  test(`${path} loads with no console errors (CSP violations and React warnings are errors)`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      // Chrome logs every 4xx as an error. A signed-out visitor's session check answering 401 is
      // the expected API contract, so ignore exactly that one message for that one URL.
      const expectedSignedOut = msg.text().includes('status of 401') && new URL(msg.location().url).pathname === '/api/v1/auth/me';
      if (!expectedSignedOut) errors.push(`${msg.text()} (${msg.location().url})`);
    });
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(errors).toEqual([]);
  });
}

test('/api/health returns JSON through the same origin', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toMatch(/^application\/json/);
  expect(await res.json()).toMatchObject({ status: 'ok' });
});
