import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../types';

/**
 * Gives every API request an ID (returned in X-Request-Id and in error bodies)
 * and sets the API security headers. Headers are set before `next()` so they are
 * also present on 404 and error responses.
 */
export const requestContext = createMiddleware<AppEnv>(async (c, next) => {
  const requestId = crypto.randomUUID();
  c.set('requestId', requestId);
  c.header('X-Request-Id', requestId);
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  await next();
});
