import { createMiddleware } from 'hono/factory';
import { errorResponse } from '../lib/errors';
import type { AppEnv } from '../types';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const JSON_TYPE = /^application\/json\s*(;|$)/i;

function hasBody(req: Request): boolean {
  const length = req.headers.get('Content-Length');
  if (length !== null) return Number(length) > 0;
  return req.body !== null;
}

/**
 * CSRF protection without tokens (see docs/SECURITY.md):
 * 1. Every state-changing request must carry an Origin header exactly equal to APP_ORIGIN.
 *    Browsers always send Origin on cross-site POST/PUT/PATCH/DELETE and scripts cannot fake it.
 * 2. Any request body must be application/json. HTML forms can only send form or text bodies,
 *    and a cross-site fetch with JSON triggers a CORS preflight, which this API never approves.
 * Together with SameSite=Lax session cookies this replaces v1's CSRF-token endpoint.
 */
export const originGuard = createMiddleware<AppEnv>(async (c, next) => {
  if (SAFE_METHODS.has(c.req.method)) return next();

  if (c.req.header('Origin') !== c.env.APP_ORIGIN) {
    return errorResponse(c, 403, 'ORIGIN_REJECTED', 'This request was blocked because it did not come from the DoingAll app.');
  }
  if (hasBody(c.req.raw) && !JSON_TYPE.test(c.req.header('Content-Type') ?? '')) {
    return errorResponse(c, 403, 'CONTENT_TYPE_REJECTED', 'This request was blocked: the API only accepts JSON.');
  }
  await next();
});
