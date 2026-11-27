// What happens when a Workers Rate Limiting binding is missing or broken. On Workers Free the
// binding may not exist at all (Phase 9 finds out). Abuse protection may switch off, but the app
// must keep working: no 500 on any request, no 429 for ordinary traffic, and a working limiter
// must still block even when another one is broken.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SessionResponse } from '../../shared/api';
import { createTestApp, FakeRateLimiter, type TestApp } from './support/test-app';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => vi.restoreAllMocks());

/** Ways a binding can be wrong. Each returns what to put in env for ONE limiter. */
const BROKEN: Record<string, () => unknown> = {
  'missing (undefined)': () => undefined,
  'missing (null)': () => null,
  'limit() throws synchronously': () => ({
    limit: () => {
      throw new Error('binding unavailable');
    },
  }),
  'limit() rejects': () => ({ limit: () => Promise.reject(new Error('binding unavailable')) }),
  'limit() resolves to nothing': () => ({ limit: async () => undefined }),
  'limit() resolves to an object with no "success"': () => ({ limit: async () => ({}) }),
  'limit is not a function': () => ({ limit: 'nope' }),
};

const allBroken = (make: () => unknown) =>
  ({ ...t.env, AUTH_LIMITER: make(), DEMO_LIMITER: make(), API_LIMITER: make(), AI_LIMITER: make() }) as unknown as Env;

let counter = 0;
const nextEmail = () => `limiter-${Date.now()}-${counter++}@example.com`;

describe.each(Object.entries(BROKEN))('every limiter %s', (_name, make) => {
  it('keeps every kind of route working: no 500 and no 429', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const client = t.client(allBroken(make));

    // Anonymous routes behind the API, AUTH and DEMO limiters.
    expect((await client.request('/api/health')).status).toBe(200);
    expect((await client.request('/api/ready')).status).toBe(200);
    expect((await client.request('/api/warm')).status).toBe(204);
    expect((await client.request('/api/v1/auth/me')).status).toBe(401);
    expect((await client.post('/api/v1/auth/login', { email: 'nobody@example.com', password: 'wrong password here' })).status).toBe(401);
    const registered = await client.post('/api/v1/auth/register', { fullName: 'Limiter Test', email: nextEmail(), password: 'a long enough password' });
    expect(registered.status).toBe(201);
    expect((await client.post('/api/v1/auth/logout')).status).toBe(204);

    // Demo start (DEMO limiter), then an AI route (AI limiter) inside the new workspace.
    const demo = await client.post('/api/v1/demo/start');
    expect(demo.status).toBe(201);
    const { workspaces } = (await demo.json()) as SessionResponse;
    const ai = await client.post(`/api/v1/organizations/${workspaces[0]!.id}/ai/suggest-workflow`, { goal: 'Onboard a new customer from enquiry to contract' });
    expect(ai.status).toBe(200);
  });

  it('keeps going well past what the limits would have allowed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const client = t.client(allBroken(make));
    const statuses = new Set<number>();
    // 25 logins from one IP: the normal AUTH limit is 10 a minute.
    for (let i = 0; i < 25; i++) {
      statuses.add((await client.post('/api/v1/auth/login', { email: 'nobody@example.com', password: 'wrong password here' }, { ip: '203.0.113.99' })).status);
    }
    expect([...statuses]).toEqual([401]);
  });
});

describe('logging when a limiter is broken', () => {
  it('logs the limiter name only, never request details', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const email = nextEmail();
    await t.client(allBroken(BROKEN['limit() rejects']!)).post('/api/v1/auth/login', { email, password: 'wrong password here' });
    const lines = warn.mock.calls.map((c) => String(c[0]));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(JSON.parse(line)).toMatchObject({ event: 'rate_limiter_error' });
      expect(line).not.toContain(email);
      expect(line).not.toContain('wrong password');
    }
  });

  it('logs "missing" when the binding does not exist', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await t.client(allBroken(BROKEN['missing (undefined)']!)).request('/api/v1/auth/me');
    const events = warn.mock.calls.map((c) => (JSON.parse(String(c[0])) as { event: string; limiter: string }));
    expect(events).toContainEqual({ event: 'rate_limiter_missing', limiter: 'API_LIMITER' });
  });
});

describe('a working limiter still blocks while another one is broken', () => {
  it('AUTH still returns 429 with Retry-After when only API is down', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = { ...t.env, AUTH_LIMITER: new FakeRateLimiter(2), API_LIMITER: BROKEN['limit() throws synchronously']!() } as unknown as Env;
    const client = t.client(env);
    const statuses: number[] = [];
    let retryAfter: string | null = null;
    for (let i = 0; i < 3; i++) {
      const res = await client.post('/api/v1/auth/login', { email: 'nobody@example.com', password: 'wrong password here' }, { ip: '203.0.113.77' });
      statuses.push(res.status);
      retryAfter = res.headers.get('retry-after');
    }
    expect(statuses).toEqual([401, 401, 429]);
    expect(retryAfter).toBe('60');
  });
});
