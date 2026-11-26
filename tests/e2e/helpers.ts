import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page, type TestInfo } from '@playwright/test';

export const WIDTHS = [320, 390, 820, 1280, 1440] as const;

/** True when running against `vite dev` (the dev-only component gallery exists there). */
export const IS_DEV_SERVER = !process.env.E2E_BASE_URL;

/** Every user id the tests create is appended here; global-teardown deletes them. */
export const CREATED_USERS_FILE = join(import.meta.dirname, '..', '..', 'test-results', 'e2e-created-users.jsonl');

export function trackUser(id: string): void {
  mkdirSync(dirname(CREATED_USERS_FILE), { recursive: true });
  appendFileSync(CREATED_USERS_FILE, `${JSON.stringify({ id })}\n`);
}

/** Unique, obviously-fake address. Teardown only deletes real (non-demo) users matching this pattern. */
export const e2eEmail = (label: string) => `e2e+${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
export const E2E_PASSWORD = 'correct horse battery staple';

/** Records the signed-in user (from the page's own cookie) for teardown, and returns it. */
export async function trackSignedInUser(page: Page): Promise<{ id: string; isDemo: boolean; email: string }> {
  const res = await page.request.get('/api/v1/auth/me');
  expect(res.status()).toBe(200);
  const { user } = (await res.json()) as { user: { id: string; isDemo: boolean; email: string } };
  trackUser(user.id);
  return user;
}

/** Writes from page.request need the app's exact Origin (the API's CSRF rule). */
export const originHeader = (page: Page) => ({ Origin: new URL(page.url()).origin });

/** Layout and a11y tests do not need the database: answer /api/warm locally. */
export async function stubWarm(page: Page): Promise<void> {
  await page.route('**/api/warm', (route) => route.fulfill({ status: 204 }));
}

/** axe with WCAG 2.0/2.1/2.2 A + AA rules. Fails on any serious or critical finding. */
export async function expectNoSeriousA11yIssues(page: Page, testInfo: TestInfo, label: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  await testInfo.attach(`axe-${label}.json`, { body: JSON.stringify(results.violations, null, 2), contentType: 'application/json' });
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.impact}: ${v.id} (${v.help}) at ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(serious, `axe serious/critical issues on ${label}`).toEqual([]);
}
