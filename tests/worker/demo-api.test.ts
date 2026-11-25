import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ApiErrorBody, DemoResetResponse, SessionResponse } from '../../shared/api';
import { runCleanup } from '../../worker/cron';
import { count, sha256 } from './support/fixtures';
import { createTestApp, type TestApp } from './support/test-app';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => t.resetLimiters());

describe('POST /api/v1/demo/start', () => {
  it('creates a demo user, a seeded workspace and a 24-hour session in one call', async () => {
    const client = t.client();
    const res = await client.post('/api/v1/demo/start');
    expect(res.status).toBe(201);
    const body = (await res.json()) as SessionResponse;

    expect(body.user).toMatchObject({ fullName: 'Demo Visitor', isDemo: true });
    expect(body.user.email).toMatch(/^demo-[0-9a-f]{12}@example\.com$/);
    const hours = (Date.parse(body.user.demoExpiresAt!) - Date.now()) / 3600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);

    expect(body.workspaces).toEqual([{ id: expect.any(String), name: 'Brightfern Studio', industry: 'PROFESSIONAL_SERVICES', role: 'OWNER', isDemo: true }]);
    expect(await count(t.db, 'tasks WHERE organization_id = $1', [body.workspaces[0]!.id])).toBe(25);

    // The session ends with the demo: idle and absolute expiry both equal the demo expiry.
    const [s] = await t.db.query<{ ok: boolean }>(
      'SELECT s.expires_at = u.demo_expires_at AND s.absolute_expires_at = u.demo_expires_at AS ok FROM sessions s JOIN app_users u ON u.id = s.user_id WHERE s.token_hash = $1',
      [sha256(client.cookies.get('da_session')!)],
    );
    expect(s!.ok).toBe(true);

    const me = (await (await client.request('/api/v1/auth/me')).json()) as SessionResponse;
    expect(me.user.isDemo).toBe(true);
  });

  it('ends a session the visitor already had', async () => {
    const client = t.client();
    await client.post('/api/v1/demo/start');
    const first = sha256(client.cookies.get('da_session')!);
    await client.post('/api/v1/demo/start');
    expect(await t.db.query('SELECT 1 FROM sessions WHERE token_hash = $1', [first])).toHaveLength(0);
  });
});

describe('active demo cap', () => {
  it('answers 503 with a friendly message once the cap is reached', async () => {
    const [active] = await t.db.query<{ n: number }>('SELECT count(*)::int AS n FROM organizations WHERE is_demo AND demo_expires_at > now()');
    const env = { ...t.env, DEMO_ACTIVE_CAP: String(active!.n + 1) };
    expect((await t.client(env).post('/api/v1/demo/start', undefined, { ip: '192.0.2.1' })).status).toBe(201);

    const full = await t.client(env).post('/api/v1/demo/start', undefined, { ip: '192.0.2.2' });
    expect(full.status).toBe(503);
    const body = (await full.json()) as ApiErrorBody;
    expect(body.error.code).toBe('DEMO_CAPACITY_REACHED');
    expect(body.error.message).toMatch(/try again in a few minutes/);
    expect(full.headers.getSetCookie()).toEqual([]);
  });
});

describe('POST /api/v1/demo/reset', () => {
  it('replaces the workspace with a fresh one and keeps the user and expiry', async () => {
    const client = t.client();
    const started = (await (await client.post('/api/v1/demo/start')).json()) as SessionResponse;
    const oldOrg = started.workspaces[0]!.id;
    await t.db.query("UPDATE tasks SET status = 'DONE' WHERE organization_id = $1", [oldOrg]);

    const res = await client.post('/api/v1/demo/reset');
    expect(res.status).toBe(200);
    const { workspaceId } = (await res.json()) as DemoResetResponse;
    expect(workspaceId).not.toBe(oldOrg);
    expect(await count(t.db, 'organizations WHERE id = $1', [oldOrg])).toBe(0);
    expect(await count(t.db, "tasks WHERE organization_id = $1 AND status <> 'DONE'", [workspaceId])).toBeGreaterThan(0);

    const me = (await (await client.request('/api/v1/auth/me')).json()) as SessionResponse;
    expect(me.user.id).toBe(started.user.id);
    expect(me.user.demoExpiresAt).toBe(started.user.demoExpiresAt);
    expect(me.workspaces.map((w) => w.id)).toEqual([workspaceId]);
    // The old fictional teammates were removed, the new ones exist.
    expect(await count(t.db, 'organization_memberships WHERE organization_id = $1', [workspaceId])).toBe(4);
  });

  it('is only for demo users', async () => {
    const client = t.client();
    await client.post('/api/v1/auth/register', { fullName: 'Real Person', email: `real-${Date.now()}@example.com`, password: 'correct horse battery' });
    const res = await client.post('/api/v1/demo/reset');
    expect(res.status).toBe(403);
  });

  it('requires a session', async () => {
    expect((await t.client().post('/api/v1/demo/reset')).status).toBe(401);
  });
});

describe('cron cleanup', () => {
  it('removes expired demos end to end; their cookies then stop working', async () => {
    const client = t.client();
    const started = (await (await client.post('/api/v1/demo/start')).json()) as SessionResponse;
    const orgId = started.workspaces[0]!.id;

    // Fast-forward this demo past its expiry.
    await t.db.query(
      "UPDATE organizations SET demo_expires_at = now() - interval '1 second' WHERE id = $1",
      [orgId],
    );
    await t.db.query(
      "UPDATE app_users SET demo_expires_at = now() - interval '1 second' WHERE id IN (SELECT user_id FROM organization_memberships WHERE organization_id = $1)",
      [orgId],
    );
    await t.db.query("UPDATE sessions SET expires_at = now() - interval '1 second', absolute_expires_at = now() - interval '1 second' WHERE user_id = $1", [
      started.user.id,
    ]);

    const result = await runCleanup(t.db);
    expect(result.deleted_demo_organizations).toBeGreaterThanOrEqual(1);
    expect(result.deleted_demo_users).toBeGreaterThanOrEqual(4);
    expect(await count(t.db, 'organizations WHERE id = $1', [orgId])).toBe(0);
    expect(await count(t.db, 'app_users WHERE id = $1', [started.user.id])).toBe(0);
    expect((await client.request('/api/v1/auth/me')).status).toBe(401);
  });
});
