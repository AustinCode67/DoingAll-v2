import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ApiErrorBody, SessionResponse } from '../../shared/api';
import { DUMMY_BCRYPT_HASH, LOGIN_SQL } from '../../worker/auth/sql';
import { sha256 } from './support/fixtures';
import { createTestApp, type TestApp } from './support/test-app';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => t.resetLimiters());

let n = 0;
const newEmail = () => `person${++n}-${Date.now()}@example.com`;
const PASSWORD = 'correct horse battery';

async function register(email = newEmail(), password = PASSWORD) {
  const client = t.client();
  const res = await client.post('/api/v1/auth/register', { fullName: 'Ada Tester', email, password });
  return { client, res, email };
}

const sessionToken = (client: ReturnType<TestApp['client']>) => client.cookies.get('da_session');

describe('register', () => {
  it('creates the account, stores only a bcrypt hash, and signs the user in', async () => {
    const { client, res, email } = await register();
    expect(res.status).toBe(201);
    const body = (await res.json()) as SessionResponse;
    expect(body).toEqual({
      user: { id: expect.any(String), fullName: 'Ada Tester', email, isDemo: false, demoExpiresAt: null },
      workspaces: [],
    });

    const cookie = res.headers.getSetCookie().join('\n');
    expect(cookie).toMatch(/^da_session=[A-Za-z0-9_-]{43};/m);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Path=\//);

    const [user] = await t.db.query<{ password_hash: string }>('SELECT password_hash FROM app_users WHERE email = $1', [email]);
    expect(user!.password_hash).toMatch(/^\$2a\$10\$/);
    expect(user!.password_hash).not.toContain(PASSWORD);

    // The database stores the SHA-256 of the cookie token, never the token itself.
    const token = sessionToken(client)!;
    const sessions = await t.db.query<{ token_hash: string }>('SELECT token_hash FROM sessions WHERE user_id = $1', [body.user.id]);
    expect(sessions).toEqual([{ token_hash: sha256(token) }]);
  });

  it('trims and lower-cases the email', async () => {
    const raw = `  Mixed.Case${++n}@Example.COM `;
    const { res } = await register(raw);
    expect(((await res.json()) as SessionResponse).user.email).toBe(raw.trim().toLowerCase());
  });

  it('rejects an email that is already registered, in any letter case', async () => {
    const { email } = await register();
    const { res } = await register(email.toUpperCase());
    expect(res.status).toBe(409);
    expect(((await res.json()) as ApiErrorBody).error.code).toBe('EMAIL_TAKEN');
  });

  it('enforces at least 10 characters', async () => {
    const { res } = await register(newEmail(), 'short');
    expect(res.status).toBe(400);
    const body = (await res.json()) as ApiErrorBody;
    expect(body.error.details).toEqual([{ path: 'password', message: 'Use at least 10 characters.' }]);
  });

  it('enforces the 72-byte bcrypt limit in bytes, not characters', async () => {
    expect((await register(newEmail(), 'a'.repeat(72))).res.status).toBe(201);
    expect((await register(newEmail(), 'a'.repeat(73))).res.status).toBe(400);
    // 37 characters but 74 bytes: "é" is 2 bytes in UTF-8.
    const { res } = await register(newEmail(), 'é'.repeat(37));
    expect(res.status).toBe(400);
    const body = (await res.json()) as ApiErrorBody;
    expect(body.error.details?.[0]?.message).toMatch(/72 bytes/);
  });

  it('never echoes the submitted password in a validation error', async () => {
    const secret = 'x'.repeat(80);
    const { res } = await register(newEmail(), secret);
    expect(await res.text()).not.toContain(secret);
  });
});

describe('login', () => {
  it('signs in with the right password and returns the workspaces', async () => {
    const { email, res: reg } = await register();
    const userId = ((await reg.json()) as SessionResponse).user.id;
    await t.db.query(
      "WITH o AS (INSERT INTO organizations (name, created_by) VALUES ('Acme Test', $1) RETURNING id) INSERT INTO organization_memberships (organization_id, user_id, role) SELECT id, $1, 'OWNER' FROM o",
      [userId],
    );
    const client = t.client();
    const res = await client.post('/api/v1/auth/login', { email: `  ${email.toUpperCase()} `, password: PASSWORD });
    expect(res.status).toBe(200);
    const body = (await res.json()) as SessionResponse;
    expect(body.user.email).toBe(email);
    expect(body.workspaces).toEqual([{ id: expect.any(String), name: 'Acme Test', industry: 'OTHER', role: 'OWNER', isDemo: false }]);
    expect(sessionToken(client)).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('gives exactly the same answer for a wrong password and an unknown email', async () => {
    const { email } = await register();
    const wrong = await t.client().post('/api/v1/auth/login', { email, password: 'wrong password!' });
    const unknown = await t.client().post('/api/v1/auth/login', { email: newEmail(), password: 'wrong password!' });
    const strip = async (res: Response) => {
      const body = (await res.json()) as ApiErrorBody;
      return { status: res.status, code: body.error.code, message: body.error.message, cookies: res.headers.getSetCookie() };
    };
    const a = await strip(wrong);
    expect(a).toEqual(await strip(unknown));
    expect(a).toEqual({ status: 401, code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.', cookies: [] });
  });

  it('runs crypt() exactly once whether the email exists or not (no timing difference by design)', async () => {
    const { email } = await register();
    // Postgres keeps per-function call counters as "pending" until it flushes statistics, and
    // PGlite never goes idle to flush, so counts carry over between calls. Measure the delta.
    const calls = async () =>
      Number((await t.pg.query<{ calls: number }>("SELECT calls FROM pg_stat_xact_user_functions WHERE funcname = 'crypt'")).rows[0]?.calls ?? 0);
    const cryptCalls = async (loginEmail: string) => {
      await t.pg.exec("BEGIN; SET LOCAL track_functions = 'all';");
      try {
        const before = await calls();
        await t.pg.query(LOGIN_SQL, [loginEmail, 'wrong password!', DUMMY_BCRYPT_HASH, sha256(String(Math.random())), null, '7 days', '30 days']);
        return (await calls()) - before;
      } finally {
        await t.pg.exec('ROLLBACK');
      }
    };
    expect(await cryptCalls(email)).toBe(1); // existing user, wrong password
    expect(await cryptCalls(newEmail())).toBe(1); // unknown email: dummy hash
  });

  it('does not let demo users (who have no password) sign in with a password', async () => {
    const demo = t.client();
    const started = (await (await demo.post('/api/v1/demo/start')).json()) as SessionResponse;
    const res = await t.client().post('/api/v1/auth/login', { email: started.user.email, password: 'anything at all' });
    expect(res.status).toBe(401);
  });

  it('rejects a login password longer than 72 bytes instead of letting bcrypt truncate it', async () => {
    const { email } = await register(newEmail(), 'b'.repeat(72));
    const res = await t.client().post('/api/v1/auth/login', { email, password: `${'b'.repeat(72)}extra` });
    expect(res.status).toBe(400);
  });

  it('replaces the session the browser already had', async () => {
    const { client, email } = await register();
    const oldHash = sha256(sessionToken(client)!);
    await client.post('/api/v1/auth/login', { email, password: PASSWORD });
    const rows = await t.db.query('SELECT 1 FROM sessions WHERE token_hash = $1', [oldHash]);
    expect(rows).toHaveLength(0);
  });
});

describe('sessions', () => {
  it('GET /auth/me returns the user with a valid session and 401 without one', async () => {
    const { client, email } = await register();
    const me = await client.request('/api/v1/auth/me');
    expect(me.status).toBe(200);
    expect(((await me.json()) as SessionResponse).user.email).toBe(email);

    const anonymous = await t.client().request('/api/v1/auth/me');
    expect(anonymous.status).toBe(401);
    expect(((await anonymous.json()) as ApiErrorBody).error.code).toBe('UNAUTHORIZED');
  });

  it('rejects and clears an idle-expired session', async () => {
    const { client } = await register();
    await t.db.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1", [sha256(sessionToken(client)!)]);
    const res = await client.request('/api/v1/auth/me');
    expect(res.status).toBe(401);
    expect(res.headers.getSetCookie().join()).toMatch(/da_session=;.*Max-Age=0/i);
    expect(sessionToken(client)).toBeUndefined();
  });

  it('rejects a session past its absolute expiry', async () => {
    const { client } = await register();
    await t.db.query("UPDATE sessions SET expires_at = now() - interval '2 seconds', absolute_expires_at = now() - interval '1 second' WHERE token_hash = $1", [
      sha256(sessionToken(client)!),
    ]);
    expect((await client.request('/api/v1/auth/me')).status).toBe(401);
  });

  it('slides the idle expiry forward at most once per hour', async () => {
    const { client } = await register();
    const hash = sha256(sessionToken(client)!);
    const expiry = async () => (await t.db.query<{ e: Date }>('SELECT expires_at AS e FROM sessions WHERE token_hash = $1', [hash]))[0]!.e.getTime();

    // Seen 10 minutes ago: no write, no new cookie.
    await t.db.query("UPDATE sessions SET last_seen_at = now() - interval '10 minutes', expires_at = now() + interval '2 days' WHERE token_hash = $1", [hash]);
    const before = await expiry();
    const quiet = await client.request('/api/v1/auth/me');
    expect(quiet.headers.getSetCookie()).toEqual([]);
    expect(await expiry()).toBe(before);

    // Seen 2 hours ago: idle expiry moves to ~7 days from now and the cookie is refreshed.
    await t.db.query("UPDATE sessions SET last_seen_at = now() - interval '2 hours' WHERE token_hash = $1", [hash]);
    const refreshed = await client.request('/api/v1/auth/me');
    expect(refreshed.headers.getSetCookie().join()).toMatch(/da_session=.*Max-Age=60\d{4}/); // ~604800 s
    expect(await expiry()).toBeGreaterThan(Date.now() + 6.9 * 24 * 3600_000);
  });

  it('never slides past the absolute expiry', async () => {
    const { client } = await register();
    const hash = sha256(sessionToken(client)!);
    await t.db.query(
      "UPDATE sessions SET last_seen_at = now() - interval '2 hours', expires_at = now() + interval '1 hour', absolute_expires_at = now() + interval '3 hours' WHERE token_hash = $1",
      [hash],
    );
    await client.request('/api/v1/auth/me');
    const [row] = await t.db.query<{ same: boolean }>('SELECT expires_at = absolute_expires_at AS same FROM sessions WHERE token_hash = $1', [hash]);
    expect(row!.same).toBe(true);
  });

  it('ignores a malformed cookie without touching the database', async () => {
    const client = t.client();
    client.cookies.set('da_session', "not-a-token'; DROP TABLE sessions;--");
    const res = await client.request('/api/v1/auth/me');
    expect(res.status).toBe(401);
  });
});

describe('logout', () => {
  it('deletes the session row, clears the cookie, and the old cookie stops working', async () => {
    const { client } = await register();
    const token = sessionToken(client)!;
    const res = await client.post('/api/v1/auth/logout');
    expect(res.status).toBe(204);
    expect(res.headers.getSetCookie().join()).toMatch(/Max-Age=0/);
    expect(await t.db.query('SELECT 1 FROM sessions WHERE token_hash = $1', [sha256(token)])).toHaveLength(0);

    const replay = t.client();
    replay.cookies.set('da_session', token);
    expect((await replay.request('/api/v1/auth/me')).status).toBe(401);
  });

  it('is safe to call without a session', async () => {
    expect((await t.client().post('/api/v1/auth/logout')).status).toBe(204);
  });
});

describe('production cookie', () => {
  it('uses the __Host- prefix with Secure, HttpOnly, SameSite=Lax and Path=/', async () => {
    const prodEnv = { ...t.env, APP_ENV: 'production' };
    const client = t.client(prodEnv);
    const res = await client.post('/api/v1/auth/register', { fullName: 'Prod Tester', email: newEmail(), password: PASSWORD });
    expect(res.status).toBe(201);
    const cookie = res.headers.getSetCookie().join();
    expect(cookie).toMatch(/^__Host-da_session=[A-Za-z0-9_-]{43};/);
    for (const attr of ['Secure', 'HttpOnly', 'SameSite=Lax', 'Path=/']) expect(cookie).toContain(attr);
    expect(cookie).not.toMatch(/Domain=/i);

    // And it is read back under the same name.
    expect((await client.request('/api/v1/auth/me')).status).toBe(200);
  });
});
