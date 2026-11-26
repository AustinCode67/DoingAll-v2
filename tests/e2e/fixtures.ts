// Playwright `test` with two additions for tests that use the real API (Neon dev branch):
//
// 1. Every test gets its own client IP. The Worker's rate limits (10 sign-ins/min, 3 demos/min)
//    are keyed on the CF-Connecting-IP header, which Cloudflare sets in production; locally there
//    is no Cloudflare, so tests set it themselves. Without this, a few journeys in one minute
//    would be rate limited by their own test run.
// 2. `seeded`: a ready-made registered account with a workspace, customers, tasks and a launched
//    workflow run, created once per worker through the API, for the page-by-page checks.
import { test as base, expect, type Browser } from '@playwright/test';
import { APP_ORIGIN, E2E_PASSWORD, e2eEmail, trackUser } from './helpers.ts';

const octet = () => Math.floor(Math.random() * 254) + 1;
export const ipHeaders = (): Record<string, string> => ({ 'CF-Connecting-IP': `10.${octet()}.${octet()}.${octet()}` });

export const test = base.extend({
  // Playwright requires this exact `{}` destructuring form for fixtures without dependencies.
  // oxlint-disable-next-line no-empty-pattern
  extraHTTPHeaders: async ({}, use) => {
    await use(ipHeaders());
  },
});
export { expect };

export interface Seed {
  storageState: Awaited<ReturnType<import('@playwright/test').BrowserContext['storageState']>>;
  orgId: string;
  email: string;
  workflowId: string;
  workflowName: string;
  runId: string;
}

async function createSeed(browser: Browser): Promise<Seed> {
  const context = await browser.newContext({ baseURL: APP_ORIGIN, extraHTTPHeaders: ipHeaders() });
  const headers = { Origin: APP_ORIGIN };
  const post = async <T>(path: string, data?: unknown, extra: Record<string, string> = {}) => {
    const res = await context.request.post(path, { data, headers: { ...headers, ...extra } });
    if (!res.ok()) throw new Error(`Seeding ${path} failed with ${res.status()}: ${await res.text()}`);
    return (await res.json()) as T;
  };

  const email = e2eEmail('seed');
  const { user } = await post<{ user: { id: string } }>('/api/v1/auth/register', { fullName: 'Seeded Owner', email, password: E2E_PASSWORD });
  trackUser(user.id);
  const org = await post<{ id: string }>('/api/v1/organizations', { name: 'Seeded Workspace', industry: 'RETAIL', description: 'Created by the end-to-end tests.' });
  const api = `/api/v1/organizations/${org.id}`;

  for (const [name, status] of [['Harbour Coffee Co.', 'ACTIVE'], ['Lumen Studio', 'LEAD'], ['Northwind Logistics', 'INACTIVE']] as const) {
    await post(`${api}/customers`, { name, status, email: `${name.split(' ')[0]!.toLowerCase()}@example.test` });
  }
  await post(`${api}/tasks`, { title: 'Call back Lumen Studio', status: 'TODO', priority: 'HIGH', dueDate: '2020-01-01' }); // overdue
  await post(`${api}/tasks`, { title: 'Send the quarterly report', status: 'IN_PROGRESS', priority: 'MEDIUM', dueDate: '2099-01-01' });
  await post(`${api}/tasks`, { title: 'Renew the domain', status: 'DONE', priority: 'LOW' });

  const workflowName = 'Onboard a new customer';
  const workflow = await post<{ id: string }>(`${api}/workflows`, {
    name: workflowName,
    description: 'From first enquiry to first order.',
    steps: [
      { title: 'Send a welcome email', priority: 'MEDIUM', dueInDays: 1 },
      { title: 'Book the kickoff call', priority: 'HIGH', dueInDays: 3 },
      { title: 'Create the first invoice', priority: 'MEDIUM', dueInDays: 7 },
    ],
  });
  await post(`${api}/workflows/${workflow.id}/activate`);
  const run = await post<{ runId: string }>(`${api}/workflows/${workflow.id}/launch`, undefined, { 'Idempotency-Key': `seed-${Date.now()}-${Math.random().toString(36).slice(2)}` });

  const storageState = await context.storageState();
  await context.close();
  return { storageState, orgId: org.id, email, workflowId: workflow.id, workflowName, runId: run.runId };
}

/** `test` signed in as a registered owner of a seeded workspace. The seed is shared by a worker's tests. */
export const seeded = test.extend<{ seed: Seed }, { workerSeed: Seed }>({
  workerSeed: [async ({ browser }, use) => await use(await createSeed(browser)), { scope: 'worker' }],
  seed: async ({ workerSeed }, use) => await use(workerSeed),
  storageState: async ({ workerSeed }, use) => await use(workerSeed.storageState),
});
