// npm.cmd run db:check [-- --env-file <file>]
// Read-only health check of the database in DATABASE_URL. Uses the same HTTP driver as
// the Worker. Never prints the connection string and never writes.
import { neon } from '@neondatabase/serverless';
import { argValue, DEFAULT_ENV_FILE, describeDatabaseUrl, readDatabaseUrl } from './lib/env.ts';
import { comparePlan, loadMigrations } from './lib/migrations.ts';
import { EXPECTED_POSTGRES_MAJOR, FUNCTIONS, TABLES } from './lib/schema.ts';

type Level = 'PASS' | 'WARN' | 'FAIL';
const results: { level: Level; text: string }[] = [];
const report = (level: Level, text: string) => {
  results.push({ level, text });
  console.log(`${level.padEnd(4)}  ${text}`);
};
const redact = (text: string) => text.replace(/postgres(?:ql)?:\/\/\S+/gi, 'postgresql://<redacted>');

async function main(): Promise<number> {
  const envFile = argValue('env-file') ?? DEFAULT_ENV_FILE;
  const url = readDatabaseUrl(envFile);
  const target = describeDatabaseUrl(url);
  console.log(`Env file : ${envFile}`);
  console.log(`Target   : ${target.isNeon ? 'Neon' : 'Postgres'} endpoint ${target.endpoint} (${target.region}), database "${target.database}"\n`);

  if (!target.pooled) report('WARN', 'Connection string is not the pooled one (hostname without "-pooler"). The brief asks for pooled.');

  const sql = neon(url);
  const q = <T>(text: string, params: unknown[] = []) =>
    sql.query(text, params, { fetchOptions: { signal: AbortSignal.timeout(20_000) } }) as Promise<T[]>;

  // 1. Connection + version. The first query also wakes the compute if it was idle.
  const t0 = Date.now();
  const [info] = await q<{ version: string; num: number }>(
    "SELECT current_setting('server_version') AS version, current_setting('server_version_num')::int AS num",
  );
  report('PASS', `Connected in ${Date.now() - t0} ms (includes compute wake-up if it was idle)`);
  const major = Math.floor((info?.num ?? 0) / 10000);
  report(major === EXPECTED_POSTGRES_MAJOR ? 'PASS' : 'FAIL', `Postgres ${info?.version} (expected major ${EXPECTED_POSTGRES_MAJOR})`);

  // 2. pgcrypto: installed, and bcrypt works (cost 4 here just to keep the check fast).
  const [ext] = await q<{ extversion: string }>("SELECT extversion FROM pg_extension WHERE extname = 'pgcrypto'");
  if (!ext) {
    report('FAIL', 'pgcrypto extension is not installed (run db:migrate)');
  } else {
    const [bf] = await q<{ ok: boolean }>("SELECT crypt('db-check', gen_salt('bf', 4)) LIKE '$2a$04$%' AS ok");
    report(bf?.ok ? 'PASS' : 'FAIL', `pgcrypto ${ext.extversion} installed; bcrypt crypt()/gen_salt() ${bf?.ok ? 'works' : 'FAILED'}`);
  }

  // 3. Migrations: every file applied, none edited, none unknown.
  const [reg] = await q<{ exists: boolean }>("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists");
  const files = loadMigrations();
  if (!reg?.exists) {
    report('FAIL', `No migrations applied yet (0 of ${files.length}). Run: npm.cmd run db:migrate`);
  } else {
    const applied = await q<{ version: string; checksum: string }>('SELECT version, checksum FROM schema_migrations ORDER BY version');
    try {
      const { pending } = comparePlan(files, applied);
      report(
        pending.length === 0 ? 'PASS' : 'FAIL',
        pending.length === 0
          ? `All ${files.length} migrations applied, checksums match (${applied.map((r) => r.version).join(', ')})`
          : `${pending.length} pending migration(s): ${pending.map((p) => p.version).join(', ')}. Run: npm.cmd run db:migrate`,
      );
    } catch (err) {
      report('FAIL', err instanceof Error ? err.message : String(err));
    }
  }

  // 4. Functions the Worker calls.
  const fnRows = await q<{ signature: string; present: boolean }>(
    'SELECT f AS signature, to_regprocedure(f) IS NOT NULL AS present FROM unnest($1::text[]) AS f',
    [[...FUNCTIONS]],
  );
  const missing = fnRows.filter((r) => !r.present).map((r) => r.signature);
  report(missing.length === 0 ? 'PASS' : 'FAIL', missing.length === 0 ? `Functions present: ${FUNCTIONS.join(', ')}` : `Missing functions: ${missing.join(', ')}`);

  // 5. Row counts per table (names come from a fixed list in code, never from input).
  const existing = await q<{ name: string }>(
    "SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY($1::text[])",
    [[...TABLES]],
  );
  const present = TABLES.filter((t) => existing.some((e) => e.name === t) && /^[a-z_]+$/.test(t));
  const absent = TABLES.filter((t) => !present.includes(t));
  if (present.length > 0) {
    const [counts] = await q<Record<string, number>>(`SELECT ${present.map((t) => `(SELECT count(*)::int FROM ${t}) AS ${t}`).join(', ')}`);
    console.log(`\n      Row counts: ${present.map((t) => `${t}=${counts?.[t] ?? '?'}`).join(', ')}\n`);
  }
  report(absent.length === 0 ? 'PASS' : 'FAIL', absent.length === 0 ? `All ${TABLES.length} tables exist` : `Missing tables: ${absent.join(', ')}`);

  if (present.includes('organizations')) {
    const [demo] = await q<{ active: number; expired: number }>(
      'SELECT count(*) FILTER (WHERE demo_expires_at > now())::int AS active, count(*) FILTER (WHERE demo_expires_at <= now())::int AS expired FROM organizations WHERE is_demo',
    );
    report('PASS', `Demo workspaces: ${demo?.active ?? 0} active, ${demo?.expired ?? 0} expired awaiting cleanup`);
  }

  // 6. v1 lesson: passwords are sent to Postgres as query parameters for crypt(), so
  //    statement logging must not record parameter values.
  const settings = await q<{ name: string; setting: string }>(
    "SELECT name, setting FROM pg_settings WHERE name IN ('log_statement', 'log_min_duration_statement', 'log_min_duration_sample', 'log_parameter_max_length', 'log_parameter_max_length_on_error')",
  );
  const s = Object.fromEntries(settings.map((r) => [r.name, r.setting]));
  const statementsLogged = ['all', 'mod'].includes(s.log_statement ?? '') || (s.log_min_duration_statement ?? '-1') !== '-1' || (s.log_min_duration_sample ?? '-1') !== '-1';
  const paramsInLogs = statementsLogged && (s.log_parameter_max_length ?? '-1') !== '0';
  const paramsOnError = (s.log_parameter_max_length_on_error ?? '0') !== '0';
  report(
    paramsInLogs || paramsOnError ? 'WARN' : 'PASS',
    `Postgres logging: log_statement=${s.log_statement}, log_min_duration_statement=${s.log_min_duration_statement}, ` +
      `log_parameter_max_length=${s.log_parameter_max_length}, log_parameter_max_length_on_error=${s.log_parameter_max_length_on_error}` +
      (paramsInLogs || paramsOnError ? ' -> parameter values (passwords) could appear in database logs' : ' -> parameter values are not logged'),
  );

  const failed = results.filter((r) => r.level === 'FAIL').length;
  const warned = results.filter((r) => r.level === 'WARN').length;
  console.log(`\n${failed === 0 ? 'db:check PASSED' : 'db:check FAILED'}: ${results.length - failed - warned} pass, ${warned} warn, ${failed} fail`);
  return failed === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(`db:check failed: ${redact(err instanceof Error ? err.message : String(err))}`);
    process.exit(1);
  },
);
