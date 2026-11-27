import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { errorResponse } from '../lib/errors';
import type { AppEnv } from '../types';

export type LimiterName = 'AUTH_LIMITER' | 'DEMO_LIMITER' | 'API_LIMITER' | 'AI_LIMITER';

/** Every limiter uses a 60-second window (wrangler.jsonc). */
const WINDOW_SECONDS = 60;

/** The visitor's IP as seen by Cloudflare. Local dev and tests have no such header. */
export function clientIp(c: Context<AppEnv>): string {
  return c.req.header('CF-Connecting-IP') ?? 'local';
}

/** Key by user when signed in, otherwise by IP. */
export function userOrIp(c: Context<AppEnv>): string {
  const session = c.get('session');
  return session ? `user:${session.user.id}` : `ip:${clientIp(c)}`;
}

/**
 * Workers Rate Limiting binding. Limits are approximate and per Cloudflare location, which is
 * fine for abuse protection. If the binding is missing or errors, the request is allowed and the
 * problem is logged: an outage of the limiter must not take the whole app down.
 */
export function rateLimit(name: LimiterName, key: (c: Context<AppEnv>) => string) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const limiter = c.env[name] as RateLimit | undefined;
    let allowed = true;
    if (!limiter) {
      console.warn(JSON.stringify({ event: 'rate_limiter_missing', limiter: name }));
    } else {
      try {
        // Block only on an explicit "no". Anything else (a malformed answer included) fails open.
        allowed = (await limiter.limit({ key: key(c) }))?.success !== false;
      } catch {
        console.warn(JSON.stringify({ event: 'rate_limiter_error', limiter: name }));
      }
    }
    if (!allowed) {
      c.header('Retry-After', String(WINDOW_SECONDS));
      return errorResponse(c, 429, 'RATE_LIMITED', 'Too many requests. Please wait a minute and try again.');
    }
    await next();
  });
}
