import { Hono } from 'hono';
import type { HealthResponse } from '../../shared/api';
import { APP_VERSION } from '../lib/version';
import { clientIp, rateLimit } from '../middleware/rate-limit';
import type { AppEnv } from '../types';

export const systemRoutes = new Hono<AppEnv>();

// Liveness only: never touches the database, so it stays fast and free.
systemRoutes.get('/health', (c) => c.json<HealthResponse>({ status: 'ok', version: APP_VERSION }));

// Pre-warm: the landing/login pages call this so Neon wakes up while the visitor is still
// typing. It does one SELECT 1 and nothing else. The browser ignores the result.
systemRoutes.get('/warm', rateLimit('API_LIMITER', (c) => `ip:${clientIp(c)}`), async (c) => {
  await c.var.db.query('SELECT 1');
  return c.body(null, 204);
});

// Readiness: proves the Worker can reach the database.
systemRoutes.get('/ready', rateLimit('API_LIMITER', (c) => `ip:${clientIp(c)}`), async (c) => {
  await c.var.db.query('SELECT 1');
  return c.json({ status: 'ready' });
});
