import { Hono } from 'hono';
import type { DemoResetResponse, SessionResponse, WorkspaceSummary } from '../../shared/api';
import { readSessionToken, writeSessionCookie } from '../auth/cookie';
import { LOGOUT_SQL, RESET_DEMO_SQL, START_DEMO_SQL } from '../auth/sql';
import { DEMO_LIFETIME, demoActiveCap } from '../lib/config';
import { randomToken, sha256Hex, TOKEN_PATTERN } from '../lib/crypto';
import { ApiError } from '../lib/errors';
import { clientIp, rateLimit } from '../middleware/rate-limit';
import { requireSession } from '../middleware/session';
import type { AppEnv } from '../types';

export const demoRoutes = new Hono<AppEnv>();

interface StartDemoRow {
  r_user_id: string;
  r_full_name: string;
  r_email: string;
  r_expires_at: Date;
  r_workspaces: WorkspaceSummary[];
}

// One call creates the demo user, the seeded workspace and the session inside Postgres.
demoRoutes.post('/start', rateLimit('DEMO_LIMITER', (c) => `ip:${clientIp(c)}`), async (c) => {
  const token = randomToken();
  const start = { text: START_DEMO_SQL, params: [await sha256Hex(token), demoActiveCap(c.env), DEMO_LIFETIME] };
  const previous = readSessionToken(c);

  // If the visitor already had a session, end it in the same transaction.
  const rows = (
    previous && TOKEN_PATTERN.test(previous)
      ? (await c.var.db.transaction([{ text: LOGOUT_SQL, params: [await sha256Hex(previous)] }, start]))[1]
      : await c.var.db.query(start.text, start.params)
  ) as StartDemoRow[] | undefined;

  const row = rows?.[0];
  if (!row) {
    throw new ApiError(503, 'DEMO_CAPACITY_REACHED', 'The live demo is very busy right now. Please try again in a few minutes.');
  }
  const expiresAt = new Date(row.r_expires_at);
  writeSessionCookie(c, token, expiresAt);
  return c.json<SessionResponse>(
    {
      user: { id: row.r_user_id, fullName: row.r_full_name, email: row.r_email, isDemo: true, demoExpiresAt: expiresAt.toISOString() },
      workspaces: row.r_workspaces,
    },
    201,
  );
});

// Replace the demo workspace with a freshly seeded one (same user, same session, same expiry).
demoRoutes.post('/reset', requireSession, async (c) => {
  const user = c.get('session')!.user;
  if (!user.isDemo) throw new ApiError(403, 'FORBIDDEN', 'Only demo workspaces can be reset.');
  const [row] = await c.var.db.query<{ workspace_id: string }>(RESET_DEMO_SQL, [user.id]);
  return c.json<DemoResetResponse>({ workspaceId: row!.workspace_id });
});
