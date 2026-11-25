import { createHash, randomUUID } from 'node:crypto';
import type { Db } from '../../../worker/db/types';

export const uid = () => randomUUID().slice(0, 8);
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/** A real bcrypt hash, made once per database by pgcrypto (cost 10). */
export async function bcryptHash(db: Db, password = 'test-password-123'): Promise<string> {
  const [row] = await db.query<{ hash: string }>("SELECT crypt($1, gen_salt('bf', 10)) AS hash", [password]);
  return row!.hash;
}

export async function insertUser(
  db: Db,
  opts: { passwordHash?: string; demo?: boolean; demoExpiresAt?: string; email?: string; fullName?: string } = {},
): Promise<string> {
  const demo = opts.demo ?? false;
  const [row] = await db.query<{ id: string }>(
    `INSERT INTO app_users (full_name, email, password_hash, is_demo, demo_expires_at)
     VALUES ($1, $2, $3, $4, $5::timestamptz) RETURNING id`,
    [
      opts.fullName ?? 'Test User',
      opts.email ?? `${demo ? 'demo' : 'user'}-${uid()}@example.com`,
      demo ? null : (opts.passwordHash ?? null),
      demo,
      demo ? (opts.demoExpiresAt ?? new Date(Date.now() + 24 * 3600_000).toISOString()) : null,
    ],
  );
  return row!.id;
}

/** A real (non-demo) workspace with its OWNER membership. */
export async function insertOrg(db: Db, ownerId: string, name = 'Test Org'): Promise<string> {
  // One statement: the org and its owner membership are created together or not at all.
  const [org] = await db.query<{ id: string }>(
    `WITH o AS (INSERT INTO organizations (name, industry, created_by) VALUES ($1, 'OTHER', $2) RETURNING id),
          m AS (INSERT INTO organization_memberships (organization_id, user_id, role) SELECT id, $2, 'OWNER' FROM o)
     SELECT id FROM o`,
    [name, ownerId],
  );
  return org!.id;
}

export async function addMember(db: Db, orgId: string, userId: string, role: 'ADMIN' | 'MEMBER' = 'MEMBER') {
  await db.query('INSERT INTO organization_memberships (organization_id, user_id, role) VALUES ($1, $2, $3)', [orgId, userId, role]);
}

export async function insertSession(db: Db, userId: string, opts: { expiresInSeconds?: number } = {}): Promise<string> {
  const tokenHash = sha256(randomUUID());
  const seconds = opts.expiresInSeconds ?? 3600;
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at, absolute_expires_at)
     VALUES ($1, $2, now() + make_interval(secs => $3), now() + make_interval(secs => greatest($3, 0) + 3600))`,
    [tokenHash, userId, seconds],
  );
  return tokenHash;
}

export async function count(db: Db, sql: string, params: unknown[] = []): Promise<number> {
  const [row] = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, params);
  return row!.n;
}

/** Expect a DbError with this SQLSTATE (and optionally this constraint name). */
export async function expectDbError(promise: Promise<unknown>, code: string, constraint?: string) {
  const { expect } = await import('vitest');
  await expect(promise).rejects.toMatchObject({ name: 'DbError', code, ...(constraint ? { constraint } : {}) });
}
