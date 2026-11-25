import type { Db } from './db/types';

export interface CleanupResult {
  deleted_demo_organizations: number;
  deleted_demo_users: number;
  deleted_sessions: number;
  deleted_idempotency_keys: number;
  deleted_ai_usage_rows: number;
}

/**
 * Cron "17 *\/6 * * *": one statement. cleanup_expired() deletes expired demo workspaces,
 * then demo users nothing references any more, then expired sessions and old housekeeping
 * rows, all in a single transaction (db/migrations/0002_demo.sql).
 */
export async function runCleanup(db: Db): Promise<CleanupResult> {
  const [result] = await db.query<CleanupResult>('SELECT * FROM cleanup_expired()');
  console.log(JSON.stringify({ event: 'cron_cleanup', ...result }));
  return result!;
}
