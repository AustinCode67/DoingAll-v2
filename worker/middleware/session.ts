import { createMiddleware } from 'hono/factory';
import type { AuthUser } from '../../shared/api';
import { clearSessionCookie, readSessionToken, writeSessionCookie } from '../auth/cookie';
import { LOAD_SESSION_SQL } from '../auth/sql';
import { SESSION_IDLE, SESSION_REFRESH_AFTER } from '../lib/config';
import { sha256Hex, TOKEN_PATTERN } from '../lib/crypto';
import { ApiError } from '../lib/errors';
import type { AppEnv } from '../types';

export interface UserRow {
  id: string;
  full_name: string;
  email: string;
  is_demo?: boolean;
  demo_expires_at?: Date | null;
}

export function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    isDemo: row.is_demo ?? false,
    demoExpiresAt: row.demo_expires_at ? new Date(row.demo_expires_at).toISOString() : null,
  };
}

interface SessionRow extends UserRow {
  expires_at: Date;
  refreshed: boolean;
}

/** Resolve the session cookie (if any) into c.var.session. Invalid or expired cookies are cleared. */
export const loadSession = createMiddleware<AppEnv>(async (c, next) => {
  c.set('session', null);
  const token = readSessionToken(c);
  if (token !== undefined) {
    let row: SessionRow | undefined;
    let tokenHash = '';
    if (TOKEN_PATTERN.test(token)) {
      tokenHash = await sha256Hex(token);
      [row] = await c.var.db.query<SessionRow>(LOAD_SESSION_SQL, [tokenHash, SESSION_IDLE, SESSION_REFRESH_AFTER]);
    }
    if (row) {
      const expiresAt = new Date(row.expires_at);
      c.set('session', { tokenHash, user: toAuthUser(row), expiresAt });
      if (row.refreshed) writeSessionCookie(c, token, expiresAt);
    } else {
      clearSessionCookie(c);
    }
  }
  await next();
});

export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.get('session')) throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in to continue.');
  await next();
});
