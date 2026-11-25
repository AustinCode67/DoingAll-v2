import type { Context } from 'hono';
import type { AppEnv } from '../types';
import { ApiError } from './errors';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: string) => UUID.test(value);

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

function invalid(path: string, message: string): never {
  throw new ApiError(400, 'VALIDATION_FAILED', 'Please check the request.', [{ path, message }]);
}

/** A path id. Malformed ids are treated as "not found" (never a database error). */
export function pathId(c: Context<AppEnv>, name: string, what: string): string {
  const value = c.req.param(name);
  if (!value || !isUuid(value)) throw new ApiError(404, 'NOT_FOUND', `${what} not found.`);
  return value;
}

export function pagination(c: Context<AppEnv>) {
  const int = (name: string, fallback: number, max: number) => {
    const raw = c.req.query(name);
    if (raw === undefined || raw === '') return fallback;
    if (!/^\d+$/.test(raw)) invalid(name, 'Must be a whole number.');
    const n = Number(raw);
    if (n < 1 || n > max) invalid(name, `Must be between 1 and ${max}.`);
    return n;
  };
  const page = int('page', 1, 100_000);
  const pageSize = int('pageSize', DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  return { page, pageSize, limit: pageSize, offset: (page - 1) * pageSize };
}

/** An optional query value that must be one of `allowed`. */
export function enumParam<T extends string>(c: Context<AppEnv>, name: string, allowed: readonly T[]): T | null {
  const raw = c.req.query(name);
  if (raw === undefined || raw === '') return null;
  if (!(allowed as readonly string[]).includes(raw)) invalid(name, `Must be one of: ${allowed.join(', ')}.`);
  return raw as T;
}

/** Search text as an ILIKE pattern, with %, _ and \ escaped so they match literally. */
export function searchPattern(c: Context<AppEnv>, name = 'q'): string | null {
  const raw = c.req.query(name)?.trim();
  if (!raw) return null;
  if (raw.length > 100) invalid(name, 'Use at most 100 characters.');
  return `%${raw.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

export function booleanParam(c: Context<AppEnv>, name: string): boolean {
  const raw = c.req.query(name);
  if (raw === undefined || raw === '' || raw === 'false') return false;
  if (raw === 'true') return true;
  return invalid(name, 'Must be true or false.');
}

/** Optional text input: blank becomes null. */
export const textOrNull = (value: string | null | undefined) => (value && value.trim() ? value.trim() : null);
