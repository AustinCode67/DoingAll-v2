import { neon, types } from '@neondatabase/serverless';
import { toDbError, type Db, type Row } from './types';

const DATE_OID = 1082;

// Return DATE columns as 'YYYY-MM-DD' strings instead of a JS Date at local midnight,
// so a due date can never shift by a day because of time zones.
const typeParsers = {
  getTypeParser: ((oid: number, format?: 'text' | 'binary') =>
    oid === DATE_OID ? (value: string) => value : types.getTypeParser(oid, format)) as typeof types.getTypeParser,
};

export interface NeonDbOptions {
  /** Per-request timeout. Covers a Neon cold start (usually well under a second). */
  timeoutMs?: number;
}

/** Db over Neon's HTTP API: one HTTPS request per query or per transaction. */
export function createNeonDb(databaseUrl: string, { timeoutMs = 10_000 }: NeonDbOptions = {}): Db {
  // Note: driver 1.2.1 parses results with the `types` given to each sql.query() call; a
  // `types` option on neon() itself is ignored for results (found by tests/neon). So the
  // parsers are passed per query below, including every statement inside a transaction.
  const sql = neon(databaseUrl);

  return {
    async query<T extends object = Row>(text: string, params: readonly unknown[] = []) {
      try {
        const rows = await sql.query(text, [...params], {
          types: typeParsers,
          fetchOptions: { signal: AbortSignal.timeout(timeoutMs) },
        });
        return rows as T[];
      } catch (err) {
        throw toDbError(err);
      }
    },

    async transaction(statements, options = {}) {
      try {
        const results = await sql.transaction(
          statements.map((s) => sql.query(s.text, [...(s.params ?? [])], { types: typeParsers })),
          { readOnly: options.readOnly ?? false, fetchOptions: { signal: AbortSignal.timeout(timeoutMs) } },
        );
        return results as Row[][];
      } catch (err) {
        throw toDbError(err);
      }
    },
  };
}
