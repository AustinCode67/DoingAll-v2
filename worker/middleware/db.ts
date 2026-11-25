import { createMiddleware } from 'hono/factory';
import { createNeonDb } from '../db/neon';
import { DbError, type Db } from '../db/types';
import type { AppEnv } from '../types';

export type DbFactory = (env: Env) => Db;

/** A Db that fails every call: used when DATABASE_URL is not configured. */
const unavailableDb: Db = {
  query: () => Promise.reject(new DbError('DB_UNAVAILABLE')),
  transaction: () => Promise.reject(new DbError('DB_UNAVAILABLE')),
};

export const neonDbFactory: DbFactory = (env) => (env.DATABASE_URL ? createNeonDb(env.DATABASE_URL) : unavailableDb);

/** Puts a Db on the context. Creating it is cheap: nothing connects until the first query. */
export function dbProvider(factory: DbFactory) {
  return createMiddleware<AppEnv>(async (c, next) => {
    c.set('db', factory(c.env));
    await next();
  });
}
