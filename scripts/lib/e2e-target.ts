// Safety rule for the browser-test cleanup (tests/e2e/global-teardown.ts).
//
// The cleanup DELETES users and workspaces from the database in DATABASE_URL. It must never run
// against anything but the development database. The repository does not contain the id of that
// database. Instead, the developer declares it once, in their own ignored .dev.vars file (or in the
// environment), as E2E_DB_ENDPOINT=ep-... (the "ep-..." part of the Neon host name; an id, not a secret).
// The cleanup then deletes only when DATABASE_URL points at that same endpoint. If the declaration is
// missing, or DATABASE_URL was changed to another database (for example a production string pasted
// by mistake), it refuses and leaves the test data in place.
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { describeDatabaseUrl } from './env.ts';

export type TeardownDecision = { allowed: true; endpoint: string } | { allowed: false; reason: string };

/** A Neon endpoint id looks like ep-cool-darkness-123456. */
const ENDPOINT_ID = /^ep-[a-z0-9]+(?:-[a-z0-9]+)+$/;

/** The declared dev endpoint: the environment wins, then the E2E_DB_ENDPOINT line in the env file. */
export function readDeclaredEndpoint(envFile: string, env: Record<string, string | undefined> = process.env): string | undefined {
  const fromEnv = env.E2E_DB_ENDPOINT?.trim();
  if (fromEnv) return fromEnv;
  if (!existsSync(envFile)) return undefined;
  return parseEnv(readFileSync(envFile, 'utf8')).E2E_DB_ENDPOINT?.trim() || undefined;
}

export function decideTeardown({ databaseUrl, declared }: { databaseUrl: string; declared: string | undefined }): TeardownDecision {
  if (!declared) {
    return { allowed: false, reason: 'E2E_DB_ENDPOINT is not set. Add E2E_DB_ENDPOINT=<your dev branch endpoint id> to .dev.vars so the cleanup can prove it is talking to the dev database.' };
  }
  if (!ENDPOINT_ID.test(declared)) {
    return { allowed: false, reason: 'E2E_DB_ENDPOINT does not look like a Neon endpoint id (expected ep-...).' };
  }
  let target;
  try {
    target = describeDatabaseUrl(databaseUrl);
  } catch {
    return { allowed: false, reason: 'DATABASE_URL is not a valid PostgreSQL URL.' };
  }
  if (!target.isNeon) return { allowed: false, reason: 'DATABASE_URL is not a Neon (*.neon.tech) database.' };
  if (target.endpoint !== declared) {
    return { allowed: false, reason: `DATABASE_URL is endpoint ${target.endpoint}, but E2E_DB_ENDPOINT declares ${declared}.` };
  }
  return { allowed: true, endpoint: target.endpoint };
}
