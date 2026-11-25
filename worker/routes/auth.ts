import { Hono } from 'hono';
import type { SessionResponse, WorkspaceSummary } from '../../shared/api';
import { loginSchema, registerSchema } from '../../shared/schemas/auth';
import { clearSessionCookie, readSessionToken, writeSessionCookie } from '../auth/cookie';
import { DUMMY_BCRYPT_HASH, LOGIN_SQL, LOGOUT_SQL, REGISTER_SQL, WORKSPACES_SQL } from '../auth/sql';
import { SESSION_ABSOLUTE, SESSION_IDLE } from '../lib/config';
import { randomToken, sha256Hex, TOKEN_PATTERN } from '../lib/crypto';
import { ApiError } from '../lib/errors';
import { parseBody } from '../lib/validate';
import { clientIp, rateLimit } from '../middleware/rate-limit';
import { requireSession, toAuthUser, type UserRow } from '../middleware/session';
import type { AppEnv } from '../types';

export const authRoutes = new Hono<AppEnv>();

const authLimit = rateLimit('AUTH_LIMITER', (c) => `ip:${clientIp(c)}`);

interface SessionRowOut extends UserRow {
  expires_at: Date;
}

authRoutes.post('/register', authLimit, async (c) => {
  const input = await parseBody(c, registerSchema);
  const token = randomToken();
  const [row] = await c.var.db.query<SessionRowOut>(REGISTER_SQL, [
    input.fullName,
    input.email,
    input.password,
    await sha256Hex(token),
    SESSION_IDLE,
    SESSION_ABSOLUTE,
  ]);
  if (!row) throw new ApiError(409, 'EMAIL_TAKEN', 'An account with this email already exists. Try signing in instead.');
  writeSessionCookie(c, token, new Date(row.expires_at));
  return c.json<SessionResponse>({ user: toAuthUser(row), workspaces: [] }, 201);
});

authRoutes.post('/login', authLimit, async (c) => {
  const input = await parseBody(c, loginSchema);
  const token = randomToken();
  const previous = readSessionToken(c);
  const [row] = await c.var.db.query<SessionRowOut & { id: string | null; workspaces: WorkspaceSummary[] }>(LOGIN_SQL, [
    input.email,
    input.password,
    DUMMY_BCRYPT_HASH,
    await sha256Hex(token),
    previous && TOKEN_PATTERN.test(previous) ? await sha256Hex(previous) : null,
    SESSION_IDLE,
    SESSION_ABSOLUTE,
  ]);
  if (!row?.id) {
    // Same answer whether the email is unknown or the password is wrong.
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
  }
  writeSessionCookie(c, token, new Date(row.expires_at));
  // The workspace list is included so the app can navigate without another round trip.
  return c.json<SessionResponse>({ user: toAuthUser(row as UserRow), workspaces: row.workspaces });
});

authRoutes.post('/logout', async (c) => {
  const token = readSessionToken(c);
  if (token && TOKEN_PATTERN.test(token)) await c.var.db.query(LOGOUT_SQL, [await sha256Hex(token)]);
  clearSessionCookie(c);
  return c.body(null, 204);
});

authRoutes.get('/me', requireSession, async (c) => {
  const session = c.get('session')!;
  const [row] = await c.var.db.query<{ workspaces: WorkspaceSummary[] }>(WORKSPACES_SQL, [session.user.id]);
  return c.json<SessionResponse>({ user: session.user, workspaces: row?.workspaces ?? [] });
});
