// Deletes the users (and their workspaces) that E2E runs created in the Neon dev branch.
// Safety: refuses unless DATABASE_URL points at the dev endpoint, and only deletes users that
// are demo users or use the e2e+…@example.test address. Never prints the connection string.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import { DEFAULT_ENV_FILE, describeDatabaseUrl, readDatabaseUrl } from '../../scripts/lib/env.ts';
import { CREATED_USERS_FILE } from './helpers.ts';

/** Neon `dev` branch endpoint (an id, not a secret). Override with E2E_DB_ENDPOINT. */
const DEV_ENDPOINT = process.env.E2E_DB_ENDPOINT ?? '<dev-endpoint-id>';

export default async function globalTeardown(): Promise<void> {
  const ids = existsSync(CREATED_USERS_FILE)
    ? [
        ...new Set(
          readFileSync(CREATED_USERS_FILE, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((line) => (JSON.parse(line) as { id: string }).id),
        ),
      ]
    : [];

  const url = readDatabaseUrl(DEFAULT_ENV_FILE);
  const target = describeDatabaseUrl(url);
  if (!target.isNeon || target.endpoint !== DEV_ENDPOINT) {
    console.warn(`[e2e teardown] Skipped: DATABASE_URL is endpoint ${target.endpoint}, not the dev endpoint ${DEV_ENDPOINT}. Test users left in place.`);
    return;
  }

  const sql = neon(url);
  // Tracked demo users, plus every e2e+…@example.test account (that address pattern is reserved
  // for tests, so this also cleans up after a run that crashed before it could track a user).
  const targets = `SELECT id FROM app_users
                    WHERE (id = ANY($1::uuid[]) AND is_demo)
                       OR (NOT is_demo AND email LIKE 'e2e+%@example.test')`;
  // Workspaces first (they cascade to members, customers, tasks, workflows, runs and invitations),
  // then the users (sessions, memberships and AI usage cascade).
  const orgs = await sql.query(`DELETE FROM organizations WHERE created_by IN (${targets}) RETURNING id`, [ids]);
  const users = await sql.query(`DELETE FROM app_users WHERE id IN (${targets}) RETURNING id`, [ids]);
  // Every demo workspace is seeded with three fictional teammates (separate demo user rows). Once
  // their workspace is gone they belong to nobody, so remove them too. Same guards as the
  // production cleanup_expired(): never a user with a session, a membership, or anything they created.
  const teammates = await sql.query(
    `DELETE FROM app_users u
      WHERE u.is_demo
        AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = u.id)
        AND NOT EXISTS (SELECT 1 FROM organization_memberships m WHERE m.user_id = u.id)
        AND NOT EXISTS (SELECT 1 FROM organizations o WHERE o.created_by = u.id)
        AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.created_by = u.id)
        AND NOT EXISTS (SELECT 1 FROM workflows w WHERE w.created_by = u.id)
        AND NOT EXISTS (SELECT 1 FROM workflow_runs r WHERE r.started_by = u.id)
        AND NOT EXISTS (SELECT 1 FROM member_invitations i WHERE i.invited_by = u.id)
      RETURNING u.id`,
  );
  rmSync(CREATED_USERS_FILE, { force: true });
  console.log(`[e2e teardown] Deleted ${users.length + teammates.length} test user(s) and ${orgs.length} workspace(s) from the Neon dev branch.`);
}
