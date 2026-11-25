export type Row = Record<string, unknown>;

export interface Statement {
  readonly text: string;
  readonly params?: readonly unknown[];
}

/**
 * The only database surface the Worker uses. Neon (production, HTTP) and PGlite (tests)
 * both implement it. There is deliberately no interactive transaction: the HTTP driver
 * cannot hold one open, so multi-row writes are single statements (CTEs) or a fixed
 * list of statements sent together.
 */
export interface Db {
  /** Run one parameterized statement and return its rows. */
  query<T extends object = Row>(text: string, params?: readonly unknown[]): Promise<T[]>;
  /** Run several statements in one transaction (all or nothing). Returns each statement's rows. */
  transaction(statements: readonly Statement[], options?: { readOnly?: boolean }): Promise<Row[][]>;
}

/** Postgres SQLSTATE codes the API reacts to. */
export const PG = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  CHECK_VIOLATION: '23514',
  NOT_NULL_VIOLATION: '23502',
  RAISE_EXCEPTION: 'P0001',
} as const;

/**
 * A database failure with no SQL, parameters or server message attached, so it is safe
 * to log. `code` is the Postgres SQLSTATE (e.g. 23505), or DB_TIMEOUT / DB_UNAVAILABLE.
 */
export class DbError extends Error {
  readonly code: string;
  readonly constraint: string | undefined;

  constructor(code: string, constraint?: string) {
    super(`Database error ${code}${constraint ? ` (${constraint})` : ''}`);
    this.name = 'DbError';
    this.code = code;
    this.constraint = constraint;
  }
}

/** Convert any driver error (Neon, PGlite, fetch) into a DbError. */
export function toDbError(err: unknown): DbError {
  if (err instanceof DbError) return err;
  if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) return new DbError('DB_TIMEOUT');
  if (typeof err === 'object' && err !== null) {
    const { code, constraint } = err as { code?: unknown; constraint?: unknown };
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
      return new DbError(code, typeof constraint === 'string' ? constraint : undefined);
    }
  }
  return new DbError('DB_UNAVAILABLE');
}
