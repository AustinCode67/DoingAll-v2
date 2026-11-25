// Opt-in: `npm.cmd run test:neon`. Talks to the real Neon branch in .dev.vars (the dev branch),
// through the same HTTP Db layer the Worker uses. Not part of `npm test` or CI.
// It creates one short-lived demo workspace and removes it again.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { readDatabaseUrl } from '../../scripts/lib/env.ts';
import { createNeonDb } from '../../worker/db/neon';
import { PG } from '../../worker/db/types';

const db = createNeonDb(readDatabaseUrl('.dev.vars'), { timeoutMs: 20_000 });
const email = `neon-it-${randomUUID().slice(0, 8)}@example.com`;

describe('Neon HTTP Db (dev branch)', () => {
  it('runs queries, transactions, error mapping, the demo seed and cleanup', async () => {
    const t0 = Date.now();
    const [user] = await db.query<{ id: string }>(
      "INSERT INTO app_users (full_name, email, is_demo, demo_expires_at) VALUES ('Neon Integration Test', $1, true, now() + interval '10 minutes') RETURNING id",
      [email],
    );
    const firstQueryMs = Date.now() - t0;
    let orgId: string | undefined;
    try {
      // Seed inside a (non-interactive) transaction, exactly as demo start will.
      const [seeded] = await db.transaction([{ text: 'SELECT create_demo_workspace($1) AS id', params: [user!.id] }]);
      orgId = (seeded![0] as { id: string }).id;

      const [stats] = await db.query<{ tasks: number; customers: number; due: unknown; started: unknown }>(
        `SELECT (SELECT count(*)::int FROM tasks WHERE organization_id = $1) AS tasks,
                (SELECT count(*)::int FROM customers WHERE organization_id = $1) AS customers,
                (SELECT due_date FROM tasks WHERE organization_id = $1 AND due_date IS NOT NULL LIMIT 1) AS due,
                (SELECT started_at FROM workflow_runs WHERE organization_id = $1 LIMIT 1) AS started`,
        [orgId],
      );
      expect(stats).toMatchObject({ tasks: 25, customers: 12 });
      expect(stats!.due).toMatch(/^\d{4}-\d{2}-\d{2}$/); // DATE stays a plain string
      expect(stats!.started).toBeInstanceOf(Date); // timestamptz becomes a Date

      // Same DATE handling for statements inside a (read-only) transaction.
      const [inTx] = await db.transaction(
        [{ text: 'SELECT due_date FROM tasks WHERE organization_id = $1 AND due_date IS NOT NULL LIMIT 1', params: [orgId] }],
        { readOnly: true },
      );
      expect((inTx![0] as { due_date: unknown }).due_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      // Postgres errors arrive as DbError with only SQLSTATE + constraint.
      await expect(
        db.query("INSERT INTO app_users (full_name, email, is_demo, demo_expires_at) VALUES ('dup', $1, true, now())", [email]),
      ).rejects.toMatchObject({ name: 'DbError', code: PG.UNIQUE_VIOLATION, constraint: 'app_users_email_key' });

      // A read-only transaction refuses writes (SQLSTATE 25006).
      await expect(
        db.transaction([{ text: "UPDATE organizations SET name = 'x' WHERE id = $1", params: [orgId] }], { readOnly: true }),
      ).rejects.toMatchObject({ name: 'DbError', code: '25006' });

      // A failing statement rolls back the whole transaction.
      await expect(
        db.transaction([
          { text: "UPDATE organizations SET name = 'Renamed' WHERE id = $1", params: [orgId] },
          { text: 'SELECT 1 / 0' },
        ]),
      ).rejects.toMatchObject({ code: '22012' });
      const [org] = await db.query<{ name: string }>('SELECT name FROM organizations WHERE id = $1', [orgId]);
      expect(org!.name).toBe('Brightfern Studio');

      // Expire this workspace and its users, then let the cron function remove them.
      await db.transaction([
        { text: "UPDATE organizations SET demo_expires_at = now() - interval '1 second' WHERE id = $1", params: [orgId] },
        {
          text: "UPDATE app_users SET demo_expires_at = now() - interval '1 second' WHERE id IN (SELECT user_id FROM organization_memberships WHERE organization_id = $1)",
          params: [orgId],
        },
      ]);
      const [cleanup] = await db.query<{ deleted_demo_organizations: number; deleted_demo_users: number }>('SELECT * FROM cleanup_expired()');
      expect(cleanup!.deleted_demo_organizations).toBeGreaterThanOrEqual(1);
      expect(cleanup!.deleted_demo_users).toBeGreaterThanOrEqual(4);
      const [left] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM app_users WHERE id = $1', [user!.id]);
      expect(left!.n).toBe(0);
      orgId = undefined;

      console.log(`first query ${firstQueryMs} ms (includes any compute wake-up), whole test ${Date.now() - t0} ms`);
    } finally {
      // Safety net if an assertion failed midway: remove whatever this test created.
      if (orgId) {
        const members = await db.query<{ user_id: string }>('SELECT user_id FROM organization_memberships WHERE organization_id = $1', [orgId]);
        await db.transaction([
          { text: 'DELETE FROM organizations WHERE id = $1', params: [orgId] },
          { text: 'DELETE FROM app_users WHERE id = ANY($1::uuid[])', params: [members.map((m) => m.user_id)] },
        ]);
      }
      await db.query('DELETE FROM app_users WHERE email = $1', [email]);
    }
  });
});
