import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { CookieOptions } from 'hono/utils/cookie';
import { isProduction } from '../lib/config';
import type { AppEnv } from '../types';

/**
 * Production: __Host-da_session (the __Host- prefix forces Secure, Path=/ and no Domain, so
 * the cookie cannot be set or overwritten by any other subdomain of workers.dev).
 * Development: da_session (plain http://localhost cannot use Secure/__Host-).
 */
const COOKIE_NAME = 'da_session';

function baseOptions(c: Context<AppEnv>): CookieOptions {
  const prod = isProduction(c.env);
  return { httpOnly: true, sameSite: 'Lax', path: '/', secure: prod, ...(prod ? { prefix: 'host' as const } : {}) };
}

export function readSessionToken(c: Context<AppEnv>): string | undefined {
  return isProduction(c.env) ? getCookie(c, COOKIE_NAME, 'host') : getCookie(c, COOKIE_NAME);
}

export function writeSessionCookie(c: Context<AppEnv>, token: string, expiresAt: Date): void {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  setCookie(c, COOKIE_NAME, token, { ...baseOptions(c), maxAge });
}

export function clearSessionCookie(c: Context<AppEnv>): void {
  deleteCookie(c, COOKIE_NAME, baseOptions(c));
}
