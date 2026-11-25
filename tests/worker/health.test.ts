import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ApiErrorBody, HealthResponse } from '../../shared/api';
import { createApp } from '../../worker/app';
import { APP_VERSION } from '../../worker/lib/version';
import { testEnv } from './helpers';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function expectApiSecurityHeaders(res: Response) {
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  expect(res.headers.get('x-request-id')).toMatch(uuid);
}

describe('GET /api/health', () => {
  it('returns ok + version as JSON with API security headers', async () => {
    const res = await createApp().request('/api/health', {}, testEnv());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^application\/json/);
    expect(await res.json()).toEqual<HealthResponse>({ status: 'ok', version: APP_VERSION });
    expectApiSecurityHeaders(res);
  });

  it('reports the same version as package.json', () => {
    // Pass a string path: in this project the global URL type is the Workers one, not Node's.
    const path = fileURLToPath(new URL('../../package.json', import.meta.url).href);
    const pkg = JSON.parse(readFileSync(path, 'utf8')) as { version: string };
    expect(APP_VERSION).toBe(pkg.version);
  });
});

describe('unknown API paths', () => {
  it('return a JSON 404 in the standard error format', async () => {
    const res = await createApp().request('/api/does-not-exist', {}, testEnv());
    expect(res.status).toBe(404);
    const body = (await res.json()) as ApiErrorBody;
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.requestId).toBe(res.headers.get('x-request-id'));
    expectApiSecurityHeaders(res);
  });

  it('treat a wrong method as not found', async () => {
    // Sent from the app's own origin, so the CSRF guard lets it reach the router.
    const res = await createApp().request('/api/health', { method: 'POST', headers: { Origin: testEnv().APP_ORIGIN } }, testEnv());
    expect(res.status).toBe(404);
    expect(((await res.json()) as ApiErrorBody).error.code).toBe('NOT_FOUND');
  });

  it('use a plain 404 outside /api', async () => {
    const res = await createApp().request('/missing.js', {}, testEnv());
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toMatch(/^text\/plain/);
  });
});

describe('unexpected errors', () => {
  it('return a generic 500 without leaking the error message', async () => {
    const app = createApp();
    app.get('/api/__boom', () => {
      throw new Error('secret detail: postgres://user:pw@host/db');
    });
    const res = await app.request('/api/__boom', {}, testEnv());
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain('secret detail');
    expect((JSON.parse(text) as ApiErrorBody).error.code).toBe('INTERNAL_ERROR');
    expectApiSecurityHeaders(res);
  });
});
