// Forward-only SQL migration runner, shared by scripts/migrate.ts (Neon) and the tests (PGlite).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface MigrationFile {
  version: string; // file name without .sql, e.g. "0001_init"
  sql: string;
  checksum: string; // sha256 of the file contents, hex
}

/** Minimal database surface the runner needs. */
export interface MigrationExecutor {
  /** Run SQL text that may contain several statements (no parameters). */
  exec(sql: string): Promise<void>;
  /** Run one parameterized statement. */
  query<T>(text: string, params?: unknown[]): Promise<T[]>;
}

export interface MigrationResult {
  applied: string[];
  alreadyApplied: string[];
}

const FILE_PATTERN = /^\d{4}_[a-z0-9_]+\.sql$/;
// Arbitrary constant: serializes concurrent migrators on the same database.
const ADVISORY_LOCK_KEY = 72_026_001;

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../db/migrations/', import.meta.url).href);

export function loadMigrations(dir: string = MIGRATIONS_DIR): MigrationFile[] {
  return readdirSync(dir)
    .filter((name) => FILE_PATTERN.test(name))
    .sort()
    .map((name) => {
      // Normalize line endings so the checksum is the same on Windows and Linux checkouts.
      const sql = readFileSync(join(dir, name), 'utf8').replace(/\r\n/g, '\n');
      return { version: name.slice(0, -4), sql, checksum: createHash('sha256').update(sql).digest('hex') };
    });
}

const CREATE_TABLE = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version    text PRIMARY KEY,
  checksum   char(64) NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
)`;

interface AppliedRow {
  version: string;
  checksum: string;
}

/** Compare the files with schema_migrations. Throws if history was edited or the DB is ahead. */
export function comparePlan(files: MigrationFile[], applied: AppliedRow[]) {
  const known = new Map(files.map((f) => [f.version, f]));
  for (const row of applied) {
    const file = known.get(row.version);
    if (!file) throw new Error(`Database has migration ${row.version}, which is not in db/migrations. Is the code out of date?`);
    if (file.checksum !== row.checksum.trim()) {
      throw new Error(`Migration ${row.version} was edited after it was applied. Add a new migration instead.`);
    }
  }
  const done = new Set(applied.map((r) => r.version));
  return { pending: files.filter((f) => !done.has(f.version)), done: files.filter((f) => done.has(f.version)) };
}

export async function readApplied(ex: MigrationExecutor): Promise<AppliedRow[]> {
  return ex.query<AppliedRow>('SELECT version, checksum FROM schema_migrations ORDER BY version');
}

export async function applyMigrations(
  ex: MigrationExecutor,
  files: MigrationFile[] = loadMigrations(),
  log: (line: string) => void = () => {},
): Promise<MigrationResult> {
  await ex.exec(CREATE_TABLE);
  const { pending, done } = comparePlan(files, await readApplied(ex));
  const applied: string[] = [];

  for (const file of pending) {
    const started = Date.now();
    await ex.exec('BEGIN');
    try {
      await ex.query('SELECT pg_advisory_xact_lock($1)', [ADVISORY_LOCK_KEY]);
      // Re-check under the lock in case another migrator applied it meanwhile.
      const already = await ex.query('SELECT 1 FROM schema_migrations WHERE version = $1', [file.version]);
      if (already.length === 0) {
        await ex.exec(file.sql);
        await ex.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [file.version, file.checksum]);
        applied.push(file.version);
        log(`applied ${file.version} (${Date.now() - started} ms)`);
      }
      await ex.exec('COMMIT');
    } catch (err) {
      await ex.exec('ROLLBACK').catch(() => {});
      throw err;
    }
  }
  return { applied, alreadyApplied: done.map((f) => f.version) };
}
