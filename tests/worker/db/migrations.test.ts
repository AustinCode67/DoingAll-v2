import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyMigrations,
  comparePlan,
  loadMigrations,
  type MigrationFile,
} from '../../../scripts/lib/migrations.ts';
import { EXPECTED_POSTGRES_MAJOR, FUNCTIONS, TABLES } from '../../../scripts/lib/schema.ts';
import { createTestDb, pgliteExecutor, type TestDb } from '../support/test-db';

let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

describe('migrations', () => {
  it('apply cleanly and are recorded with checksums', async () => {
    const files = loadMigrations();
    expect(files.map((f) => f.version)).toEqual(['0001_init', '0002_demo', '0003_auth_demo', '0004_ai_neurons']);
    const rows = await t.db.query<{ version: string; checksum: string }>('SELECT version, checksum FROM schema_migrations ORDER BY version');
    expect(rows).toEqual(files.map((f) => ({ version: f.version, checksum: f.checksum })));
  });

  it('are a no-op when run again', async () => {
    const result = await applyMigrations(pgliteExecutor(t.pg));
    expect(result.applied).toEqual([]);
    expect(result.alreadyApplied).toEqual(['0001_init', '0002_demo', '0003_auth_demo', '0004_ai_neurons']);
  });

  it('refuse to run when an applied file was edited', () => {
    const files = loadMigrations();
    const applied = files.map((f) => ({ version: f.version, checksum: f.checksum }));
    const edited = files.map((f, i) => (i === 0 ? { ...f, checksum: '0'.repeat(64) } : f));
    expect(() => comparePlan(edited, applied)).toThrow(/edited after it was applied/);
  });

  it('refuse to run when the database has a migration the code does not know', () => {
    expect(() => comparePlan([], [{ version: '9999_future', checksum: 'x' }])).toThrow(/not in db\/migrations/);
  });

  it('roll back a failing migration completely', async () => {
    const fresh = await createTestDb({ migrate: false });
    try {
      const bad: MigrationFile = { version: '0003_bad', sql: 'CREATE TABLE half_done (id int); SELECT 1/0;', checksum: 'b'.repeat(64) };
      await expect(applyMigrations(pgliteExecutor(fresh.pg), [...loadMigrations(), bad])).rejects.toThrow(/division by zero/);
      const [state] = await fresh.db.query<{ table_exists: boolean; versions: string[] }>(
        "SELECT to_regclass('public.half_done') IS NOT NULL AS table_exists, array(SELECT version FROM schema_migrations ORDER BY version) AS versions",
      );
      expect(state).toEqual({ table_exists: false, versions: ['0001_init', '0002_demo', '0003_auth_demo', '0004_ai_neurons'] });
    } finally {
      await fresh.close();
    }
  });

  it('produce the same checksum for CRLF and LF checkouts', () => {
    // Scratch folder inside the project's ignored test-results/ (nothing is written outside v2).
    mkdirSync(join(process.cwd(), 'test-results'), { recursive: true });
    const dir = mkdtempSync(join(process.cwd(), 'test-results', 'mig-'));
    try {
      writeFileSync(join(dir, '0001_x.sql'), 'SELECT 1;\nSELECT 2;\n');
      const lf = loadMigrations(dir)[0]!.checksum;
      writeFileSync(join(dir, '0001_x.sql'), 'SELECT 1;\r\nSELECT 2;\r\n');
      expect(loadMigrations(dir)[0]!.checksum).toBe(lf);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('schema', () => {
  it(`runs on Postgres ${EXPECTED_POSTGRES_MAJOR}, the same major version as Neon`, async () => {
    const [row] = await t.db.query<{ num: string }>("SELECT current_setting('server_version_num') AS num");
    expect(Math.floor(Number(row!.num) / 10000)).toBe(EXPECTED_POSTGRES_MAJOR);
  });

  it('has exactly the tables listed in scripts/lib/schema.ts', async () => {
    const rows = await t.db.query<{ name: string }>(
      "SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1",
    );
    expect(rows.map((r) => r.name)).toEqual([...TABLES].sort());
  });

  it('has the functions the Worker calls', async () => {
    const rows = await t.db.query<{ ok: boolean }>('SELECT to_regprocedure(f) IS NOT NULL AS ok FROM unnest($1::text[]) f', [[...FUNCTIONS]]);
    expect(rows.every((r) => r.ok)).toBe(true);
  });

  it('has pgcrypto bcrypt producing $2a$10$ hashes that verify', async () => {
    const [row] = await t.db.query<{ h: string; ok: boolean; bad: boolean }>(
      "WITH x AS (SELECT crypt('long enough password', gen_salt('bf', 10)) AS h) SELECT h, h = crypt('long enough password', h) AS ok, h = crypt('wrong', h) AS bad FROM x",
    );
    expect(row!.h).toMatch(/^\$2a\$10\$[./A-Za-z0-9]{53}$/);
    expect(row!.ok).toBe(true);
    expect(row!.bad).toBe(false);
  });
});
