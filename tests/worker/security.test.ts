import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ApiErrorBody } from '../../shared/api';
import { createApp } from '../../worker/app';
import { DbError } from '../../worker/db/types';
import { testEnv } from './helpers';
import { createTestApp, TestClient, type TestApp } from './support/test-app';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => t.resetLimiters());

const code = async (res: Response) => ((await res.json()) as ApiErrorBody).error.code;
const login = { email: 'nobody@example.com', password: 'whatever password' };

describe('CSRF protection: Origin + JSON', () => {
  it('rejects a write request with no Origin header', async () => {
    const res = await t.client().post('/api/v1/auth/login', login, { headers: { Origin: null } });
    expect(res.status).toBe(403);
    expect(await code(res)).toBe('ORIGIN_REJECTED');
  });

  it('rejects a write request from another origin', async () => {
    for (const origin of ['https://evil.example', 'http://localhost:5174', 'null', 'http://localhost:5173.evil.example']) {
      const res = await t.client().post('/api/v1/auth/login', login, { headers: { Origin: origin } });
      expect({ origin, status: res.status }).toEqual({ origin, status: 403 });
    }
  });

  it('rejects form and text bodies even from the right origin', async () => {
    for (const type of ['application/x-www-form-urlencoded', 'text/plain', 'multipart/form-data; boundary=x']) {
      const res = await t.client().request('/api/v1/auth/login', { method: 'POST', body: 'a=b', headers: { 'Content-Type': type } });
      expect(res.status).toBe(403);
      expect(await code(res)).toBe('CONTENT_TYPE_REJECTED');
    }
  });

  it('allows reads without an Origin header', async () => {
    expect((await t.client().request('/api/health')).status).toBe(200);
  });

  it('accepts the app origin with a JSON body', async () => {
    const res = await t.client().post('/api/v1/auth/login', login);
    expect(res.status).toBe(401); // got past the guard to the credential check
  });
});

describe('request validation', () => {
  it('rejects malformed JSON with 400', async () => {
    const res = await t.client().request('/api/v1/auth/login', { method: 'POST', body: '{"email":', headers: { 'Content-Type': 'application/json' } });
    expect(res.status).toBe(400);
    expect(await code(res)).toBe('VALIDATION_FAILED');
  });

  it('rejects bodies over 64 KB with 413', async () => {
    const res = await t.client().post('/api/v1/auth/register', { fullName: 'x'.repeat(70_000), email: 'big@example.com', password: 'long enough password' });
    expect(res.status).toBe(413);
    expect(await code(res)).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('rate limiting', () => {
  it('limits login attempts to 10 per minute per IP, with Retry-After', async () => {
    const client = t.client();
    for (let i = 0; i < 10; i++) {
      expect((await client.post('/api/v1/auth/login', login, { ip: '203.0.113.7' })).status).toBe(401);
    }
    const blocked = await client.post('/api/v1/auth/login', login, { ip: '203.0.113.7' });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('60');
    expect(await code(blocked)).toBe('RATE_LIMITED');

    // Another IP is unaffected.
    expect((await client.post('/api/v1/auth/login', login, { ip: '198.51.100.9' })).status).toBe(401);
  });

  it('limits demo starts to 3 per minute per IP', async () => {
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await t.client().post('/api/v1/demo/start', undefined, { ip: '203.0.113.50' })).status);
    expect(statuses).toEqual([201, 201, 201, 429]);
  });

  it('applies the general API limit per signed-in user', async () => {
    const limiter = t.limiters.API_LIMITER;
    const client = t.client();
    await client.post('/api/v1/demo/start', undefined, { ip: '203.0.113.60' });
    limiter.reset();
    for (let i = 0; i < 120; i++) await client.request('/api/v1/auth/me');
    expect((await client.request('/api/v1/auth/me')).status).toBe(429);
    // A different (anonymous) visitor is keyed by IP and still allowed.
    expect((await t.client().request('/api/v1/auth/me', { ip: '198.51.100.1' })).status).toBe(401);
  });

  it('lets requests through (and logs) if a limiter binding is missing', async () => {
    const env = { ...t.env, AUTH_LIMITER: undefined } as unknown as Env;
    const res = await t.client(env).post('/api/v1/auth/login', login);
    expect(res.status).toBe(401);
  });
});

describe('security headers and error hygiene', () => {
  it('sets the API headers on every kind of response', async () => {
    const responses = [
      await t.client().request('/api/health'),
      await t.client().request('/api/v1/auth/me'),
      await t.client().post('/api/v1/auth/login', login, { headers: { Origin: null } }),
      await t.client().request('/api/nope'),
    ];
    for (const res of responses) {
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    }
  });

  it('turns a database outage into a friendly 503 without details', async () => {
    const failing = {
      query: () => Promise.reject(new DbError('DB_TIMEOUT')),
      transaction: () => Promise.reject(new DbError('DB_TIMEOUT')),
    };
    const app = createApp({ getDb: () => failing });
    const client = new TestClient(app, testEnv());
    for (const path of ['/api/warm', '/api/ready']) {
      const res = await client.request(path);
      expect(res.status).toBe(503);
      expect(await code(res)).toBe('SERVICE_UNAVAILABLE');
    }
    const login503 = await client.post('/api/v1/auth/login', login);
    expect(login503.status).toBe(503);
  });

  it('warm and ready work against a live database', async () => {
    expect((await t.client().request('/api/warm')).status).toBe(204);
    const ready = await t.client().request('/api/ready');
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ status: 'ready' });
  });
});
