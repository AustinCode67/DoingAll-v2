// npm.cmd run db:migrate [-- --env-file <file> --confirm-endpoint <ep-id>]
// Applies pending db/migrations/*.sql to DATABASE_URL, one transaction per file.
// Never prints the connection string.
import { Client, neonConfig } from '@neondatabase/serverless';
import { argValue, DEFAULT_ENV_FILE, describeDatabaseUrl, readDatabaseUrl } from './lib/env.ts';
import { applyMigrations, loadMigrations, type MigrationExecutor } from './lib/migrations.ts';

// Migration files hold many statements, which the HTTP driver cannot send, so this
// script uses the driver's WebSocket Client (Node 22+ has a global WebSocket).
neonConfig.webSocketConstructor = WebSocket;

const redact = (text: string) => text.replace(/postgres(?:ql)?:\/\/\S+/gi, 'postgresql://<redacted>');

async function main(): Promise<number> {
  const envFile = argValue('env-file') ?? DEFAULT_ENV_FILE;
  const url = readDatabaseUrl(envFile);
  const target = describeDatabaseUrl(url);
  if (!target.isNeon) throw new Error('This script only targets Neon (*.neon.tech) databases.');

  console.log(`Env file : ${envFile}`);
  console.log(`Target   : Neon endpoint ${target.endpoint} (${target.region}), database "${target.database}", ${target.pooled ? 'pooled' : 'direct'} connection`);

  // Anything other than the local dev file (e.g. production in Phase 9) needs an explicit confirmation.
  if (envFile !== DEFAULT_ENV_FILE && argValue('confirm-endpoint') !== target.endpoint) {
    console.error(`Refusing to migrate: re-run with --confirm-endpoint ${target.endpoint} after checking this is the right branch.`);
    return 1;
  }

  const files = loadMigrations();
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const ex: MigrationExecutor = {
      exec: async (sql) => {
        await client.query(sql);
      },
      query: async <T>(text: string, params: unknown[] = []) => (await client.query(text, params)).rows as T[],
    };
    const result = await applyMigrations(ex, files, (line) => console.log(`  ${line}`));
    console.log(`Already applied: ${result.alreadyApplied.length ? result.alreadyApplied.join(', ') : 'none'}`);
    console.log(result.applied.length ? `Applied now: ${result.applied.join(', ')}` : 'Nothing to apply: database is up to date.');
    return 0;
  } finally {
    await client.end();
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(`db:migrate failed: ${redact(err instanceof Error ? err.message : String(err))}`);
    process.exit(1);
  },
);
