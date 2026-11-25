// In-memory Postgres for tests: PGlite (Postgres 18.7 compiled to WebAssembly, same as Neon) + pgcrypto.
// Runs the real migrations with the same runner as `npm.cmd run db:migrate`.
import { PGlite, types } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { applyMigrations, type MigrationExecutor } from '../../../scripts/lib/migrations.ts';
import { toDbError, type Db, type Row } from '../../../worker/db/types';

export interface TestDb {
  db: Db;
  pg: PGlite;
  close(): Promise<void>;
}

export function pgliteExecutor(pg: PGlite): MigrationExecutor {
  return {
    exec: async (sql) => {
      await pg.exec(sql);
    },
    query: async <T>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows,
  };
}

/** Same contract as createNeonDb (worker/db/neon.ts), including DbError and DATE-as-string. */
export function pgliteDb(pg: PGlite): Db {
  return {
    async query<T extends object = Row>(text: string, params: readonly unknown[] = []) {
      try {
        return (await pg.query<T>(text, [...params])).rows;
      } catch (err) {
        throw toDbError(err);
      }
    },
    async transaction(statements, options = {}) {
      try {
        return await pg.transaction(async (tx) => {
          if (options.readOnly) await tx.exec('SET TRANSACTION READ ONLY');
          const out: Row[][] = [];
          for (const s of statements) out.push((await tx.query<Row>(s.text, [...(s.params ?? [])])).rows);
          return out;
        });
      } catch (err) {
        throw toDbError(err);
      }
    },
  };
}

export async function createTestDb({ migrate = true } = {}): Promise<TestDb> {
  const pg = await PGlite.create({
    extensions: { pgcrypto },
    parsers: { [types.DATE]: (value: string) => value },
  });
  if (migrate) await applyMigrations(pgliteExecutor(pg));
  return { db: pgliteDb(pg), pg, close: () => pg.close() };
}
