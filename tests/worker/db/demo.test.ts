import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PG } from '../../../worker/db/types';
import { bcryptHash, count, expectDbError, insertOrg, insertSession, insertUser, sha256, uid } from '../support/fixtures';
import { createTestDb, type TestDb } from '../support/test-db';

let t: TestDb;
let hash: string;
beforeAll(async () => {
  t = await createTestDb();
  hash = await bcryptHash(t.db);
});
afterAll(async () => {
  await t.close();
});

async function demoWorkspace(expiresAt?: string) {
  const userId = await insertUser(t.db, { demo: true, ...(expiresAt ? { demoExpiresAt: expiresAt } : {}) });
  const [row] = await t.db.query<{ org: string }>('SELECT create_demo_workspace($1) AS org', [userId]);
  return { userId, orgId: row!.org };
}

const minutesFromNow = (m: number) => new Date(Date.now() + m * 60_000).toISOString();

describe('create_demo_workspace', () => {
  it('seeds one fictional workspace with the planned data', async () => {
    const { userId, orgId } = await demoWorkspace();
    const [s] = await t.db.query<Record<string, number | boolean | string>>(
      `SELECT
         (SELECT name FROM organizations WHERE id = $1) AS org_name,
         (SELECT is_demo FROM organizations WHERE id = $1) AS org_is_demo,
         (SELECT count(*)::int FROM customers WHERE organization_id = $1) AS customers,
         (SELECT count(*)::int FROM customers WHERE organization_id = $1 AND status = 'ACTIVE') AS active,
         (SELECT count(*)::int FROM customers WHERE organization_id = $1 AND status = 'LEAD') AS leads,
         (SELECT count(*)::int FROM customers WHERE organization_id = $1 AND status = 'INACTIVE') AS inactive,
         (SELECT count(*)::int FROM tasks WHERE organization_id = $1) AS tasks,
         (SELECT count(DISTINCT status)::int FROM tasks WHERE organization_id = $1) AS statuses,
         (SELECT count(DISTINCT priority)::int FROM tasks WHERE organization_id = $1) AS priorities,
         (SELECT count(*)::int FROM tasks WHERE organization_id = $1 AND status <> 'DONE'
            AND due_date < (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date) AS overdue,
         (SELECT count(*)::int FROM tasks WHERE organization_id = $1 AND status <> 'DONE' AND assigned_to IS NULL) AS unassigned_open,
         (SELECT count(*)::int FROM tasks WHERE organization_id = $1 AND completed_at > now() - interval '7 days') AS done_this_week,
         (SELECT count(DISTINCT assigned_to)::int FROM tasks WHERE organization_id = $1) AS assignees,
         (SELECT count(*)::int FROM organization_memberships WHERE organization_id = $1) AS members,
         (SELECT string_agg(role, ',' ORDER BY role) FROM organization_memberships WHERE organization_id = $1) AS roles,
         (SELECT count(*)::int FROM workflows WHERE organization_id = $1) AS workflows,
         (SELECT count(*)::int FROM workflows WHERE organization_id = $1 AND status = 'ACTIVE') AS active_workflows,
         (SELECT count(*)::int FROM workflow_runs WHERE organization_id = $1) AS runs`,
      [orgId],
    );
    expect(s).toEqual({
      org_name: 'Brightfern Studio',
      org_is_demo: true,
      customers: 12,
      active: 6,
      leads: 4,
      inactive: 2,
      tasks: 25,
      statuses: 3,
      priorities: 4,
      overdue: 3,
      unassigned_open: 1,
      done_this_week: expect.any(Number),
      assignees: 4,
      members: 4,
      roles: 'ADMIN,MEMBER,MEMBER,OWNER',
      workflows: 3,
      active_workflows: 2,
      runs: 2,
    });
    expect(s!.done_this_week).toBeGreaterThan(0);

    // Teammates are fictional demo users on example.com that expire with the owner.
    const mates = await t.db.query<{ email: string; is_demo: boolean; same_expiry: boolean }>(
      `SELECT u.email, u.is_demo, u.demo_expires_at = o.demo_expires_at AS same_expiry
         FROM organization_memberships m JOIN app_users u ON u.id = m.user_id JOIN app_users o ON o.id = $2
        WHERE m.organization_id = $1 AND m.user_id <> $2`,
      [orgId, userId],
    );
    expect(mates).toHaveLength(3);
    for (const m of mates) {
      expect(m.email).toMatch(/@example\.com$/);
      expect(m.is_demo).toBe(true);
      expect(m.same_expiry).toBe(true);
    }
  });

  it('creates two completed onboarding runs, each linked to 5 DONE tasks', async () => {
    const { orgId } = await demoWorkspace();
    const runs = await t.db.query<{ linked: number; done: number; steps: number }>(
      `SELECT count(rt.task_id)::int AS linked,
              count(*) FILTER (WHERE t.status = 'DONE')::int AS done,
              (SELECT count(*)::int FROM workflow_steps s WHERE s.workflow_id = r.workflow_id) AS steps
         FROM workflow_runs r
         JOIN workflow_run_tasks rt ON rt.workflow_run_id = r.id
         JOIN tasks t ON t.id = rt.task_id
        WHERE r.organization_id = $1
        GROUP BY r.id, r.workflow_id`,
      [orgId],
    );
    expect(runs).toEqual([
      { linked: 5, done: 5, steps: 5 },
      { linked: 5, done: 5, steps: 5 },
    ]);
  });

  it('gives each workspace unique teammate emails', async () => {
    const a = await demoWorkspace();
    const b = await demoWorkspace();
    expect(a.orgId).not.toBe(b.orgId);
    expect(await count(t.db, "app_users WHERE email LIKE 'aisha.rahman+%@example.com'")).toBeGreaterThanOrEqual(2);
  });

  it('refuses real (non-demo) users', async () => {
    const real = await insertUser(t.db, { passwordHash: hash });
    await expectDbError(t.db.query('SELECT create_demo_workspace($1)', [real]), PG.CHECK_VIOLATION);
  });
});

describe('cleanup_expired', () => {
  it('cannot delete a demo user before their workspace (proves the ordering matters)', async () => {
    const { userId } = await demoWorkspace();
    await expectDbError(t.db.query('DELETE FROM app_users WHERE id = $1', [userId]), PG.FOREIGN_KEY_VIOLATION);
  });

  it('removes expired demo data and sessions in one call, and keeps everything else', async () => {
    // Clear leftovers from other tests so the returned counts are exact.
    await t.db.query("UPDATE organizations SET demo_expires_at = now() + interval '1 day' WHERE is_demo");
    await t.db.query("UPDATE app_users SET demo_expires_at = now() + interval '1 day' WHERE is_demo");
    await t.db.query('DELETE FROM sessions');

    const expired = await demoWorkspace(minutesFromNow(-1));
    const expiredSession = await insertSession(t.db, expired.userId);
    const active = await demoWorkspace(minutesFromNow(60));
    const activeSession = await insertSession(t.db, active.userId);

    const realUser = await insertUser(t.db, { passwordHash: hash });
    const realOrg = await insertOrg(t.db, realUser);
    const liveSession = await insertSession(t.db, realUser, { expiresInSeconds: 3600 });
    const deadSession = await insertSession(t.db, realUser, { expiresInSeconds: -60 });

    await t.db.query(
      "INSERT INTO idempotency_keys (organization_id, user_id, operation, key_hash, created_at) VALUES ($1, $2, 'launch', $3, now() - interval '8 days'), ($1, $2, 'launch', $4, now())",
      [realOrg, realUser, sha256(uid()), sha256(uid())],
    );
    await t.db.query(
      "INSERT INTO ai_usage (day, user_id, operation, count) VALUES (current_date - 40, $1, 'suggest', 3), (current_date, $1, 'suggest', 1)",
      [realUser],
    );

    const [result] = await t.db.query('SELECT * FROM cleanup_expired()');
    expect(result).toEqual({
      deleted_demo_organizations: 1,
      deleted_demo_users: 4, // the demo owner + 3 fictional teammates
      deleted_sessions: 1, // the real user's expired session (the demo session went with its user)
      deleted_idempotency_keys: 1,
      deleted_ai_usage_rows: 1,
    });

    expect(await count(t.db, 'organizations WHERE id = $1', [expired.orgId])).toBe(0);
    expect(await count(t.db, 'tasks WHERE organization_id = $1', [expired.orgId])).toBe(0);
    expect(await count(t.db, 'app_users WHERE id = $1', [expired.userId])).toBe(0);
    expect(await count(t.db, 'sessions WHERE token_hash = ANY($1::text[])', [[expiredSession, deadSession]])).toBe(0);

    expect(await count(t.db, 'organizations WHERE id = ANY($1::uuid[])', [[active.orgId, realOrg]])).toBe(2);
    expect(await count(t.db, 'tasks WHERE organization_id = $1', [active.orgId])).toBe(25);
    expect(await count(t.db, 'sessions WHERE token_hash = ANY($1::text[])', [[activeSession, liveSession]])).toBe(2);
    expect(await count(t.db, 'idempotency_keys WHERE user_id = $1', [realUser])).toBe(1);
    expect(await count(t.db, 'ai_usage WHERE user_id = $1', [realUser])).toBe(1);

    // Running it again finds nothing to do.
    const [again] = await t.db.query('SELECT * FROM cleanup_expired()');
    expect(Object.values(again!)).toEqual([0, 0, 0, 0, 0]);
  });

  it('postpones (instead of failing on) an expired demo user that is still referenced', async () => {
    // A demo user whose own expiry passed, but whose workspace is still active.
    const { userId, orgId } = await demoWorkspace(minutesFromNow(60));
    await t.db.query("UPDATE app_users SET demo_expires_at = now() - interval '1 minute' WHERE id = $1", [userId]);

    await expect(t.db.query('SELECT * FROM cleanup_expired()')).resolves.toHaveLength(1);
    expect(await count(t.db, 'app_users WHERE id = $1', [userId])).toBe(1);
    expect(await count(t.db, 'organizations WHERE id = $1', [orgId])).toBe(1);
  });
});
