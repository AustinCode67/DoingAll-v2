import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PG } from '../../../worker/db/types';
import { addMember, bcryptHash, count, expectDbError, insertOrg, insertSession, insertUser, sha256, uid } from '../support/fixtures';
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

const user = (opts: Parameters<typeof insertUser>[1] = {}) => insertUser(t.db, { passwordHash: hash, ...opts });

async function insertTask(orgId: string, createdBy: string, extra: { assignedTo?: string | null; status?: string; title?: string } = {}) {
  const [row] = await t.db.query<{ id: string }>(
    'INSERT INTO tasks (organization_id, title, status, assigned_to, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [orgId, extra.title ?? 'Task', extra.status ?? 'TODO', extra.assignedTo ?? null, createdBy],
  );
  return row!.id;
}

async function insertWorkflow(orgId: string, createdBy: string, status = 'DRAFT') {
  const [row] = await t.db.query<{ id: string }>(
    "INSERT INTO workflows (organization_id, name, status, created_by) VALUES ($1, 'Flow', $2, $3) RETURNING id",
    [orgId, status, createdBy],
  );
  return row!.id;
}

async function insertStep(workflowId: string, orgId: string, order: number, assignedTo: string | null = null) {
  const [row] = await t.db.query<{ id: string }>(
    "INSERT INTO workflow_steps (workflow_id, organization_id, step_order, title, assigned_to) VALUES ($1, $2, $3, 'Step', $4) RETURNING id",
    [workflowId, orgId, order, assignedTo],
  );
  return row!.id;
}

describe('app_users constraints', () => {
  it('reject a duplicate email', async () => {
    const email = `dup-${uid()}@example.com`;
    await user({ email });
    await expectDbError(user({ email }), PG.UNIQUE_VIOLATION, 'app_users_email_key');
  });

  it('reject an email that is not trimmed and lower-case', async () => {
    await expectDbError(user({ email: `Mixed-${uid()}@Example.com` }), PG.CHECK_VIOLATION, 'app_users_email_normalized');
    await expectDbError(user({ email: ` pad-${uid()}@example.com` }), PG.CHECK_VIOLATION, 'app_users_email_normalized');
  });

  it('require a password for real users and forbid one for demo users', async () => {
    await expectDbError(insertUser(t.db, {}), PG.CHECK_VIOLATION, 'app_users_demo_shape');
    await expectDbError(
      t.db.query("INSERT INTO app_users (full_name, email, password_hash, is_demo, demo_expires_at) VALUES ('D', $1, $2, true, now())", [`d-${uid()}@example.com`, hash]),
      PG.CHECK_VIOLATION,
      'app_users_demo_shape',
    );
    await expect(insertUser(t.db, { demo: true })).resolves.toMatch(/^[0-9a-f-]{36}$/);
  });

  it('accept only pgcrypto bcrypt hashes', async () => {
    await expectDbError(user({ passwordHash: 'plain-text-password' }), PG.CHECK_VIOLATION, 'app_users_password_hash_bcrypt');
    await expectDbError(user({ passwordHash: hash.replace('$2a$', '$2b$') }), PG.CHECK_VIOLATION, 'app_users_password_hash_bcrypt');
  });
});

describe('memberships and demo isolation', () => {
  it('allow exactly one OWNER per workspace', async () => {
    const org = await insertOrg(t.db, await user());
    await expectDbError(addMember(t.db, org, await user(), 'OWNER' as 'ADMIN'), PG.UNIQUE_VIOLATION, 'organization_memberships_one_owner');
  });

  it('reject an unknown role', async () => {
    const org = await insertOrg(t.db, await user());
    await expectDbError(addMember(t.db, org, await user(), 'GUEST' as 'ADMIN'), PG.CHECK_VIOLATION, 'organization_memberships_role');
  });

  it('keep demo users out of real workspaces', async () => {
    const realOrg = await insertOrg(t.db, await user());
    const demoUser = await insertUser(t.db, { demo: true });
    await expectDbError(addMember(t.db, realOrg, demoUser), PG.CHECK_VIOLATION, 'demo_isolation');
  });

  it('keep real users out of demo workspaces', async () => {
    const demoOwner = await insertUser(t.db, { demo: true });
    const [{ id: demoOrg }] = (await t.db.query<{ id: string }>('SELECT create_demo_workspace($1) AS id', [demoOwner])) as [{ id: string }];
    await expectDbError(addMember(t.db, demoOrg, await user()), PG.CHECK_VIOLATION, 'demo_isolation');
  });

  it('stop a demo user from creating a real workspace', async () => {
    await expectDbError(insertOrg(t.db, await insertUser(t.db, { demo: true })), PG.CHECK_VIOLATION, 'demo_isolation');
  });
});

describe('tasks', () => {
  it('reject blank titles, unknown status and unknown priority', async () => {
    const owner = await user();
    const org = await insertOrg(t.db, owner);
    await expectDbError(insertTask(org, owner, { title: '   ' }), PG.CHECK_VIOLATION, 'tasks_title_not_blank');
    await expectDbError(insertTask(org, owner, { status: 'BLOCKED' }), PG.CHECK_VIOLATION, 'tasks_status');
    await expectDbError(
      t.db.query("INSERT INTO tasks (organization_id, title, priority, created_by) VALUES ($1, 'x', 'CRITICAL', $2)", [org, owner]),
      PG.CHECK_VIOLATION,
      'tasks_priority',
    );
  });

  it('only accept assignees who are members of the same workspace', async () => {
    const owner = await user();
    const org = await insertOrg(t.db, owner);
    const outsider = await user();
    await insertOrg(t.db, outsider, 'Other org');
    await expectDbError(insertTask(org, owner, { assignedTo: outsider }), PG.FOREIGN_KEY_VIOLATION, 'tasks_assignee_is_member');
    await expect(insertTask(org, owner, { assignedTo: owner })).resolves.toBeTruthy();
  });

  it('track completed_at when the status moves to and from DONE', async () => {
    const owner = await user();
    const task = await insertTask(await insertOrg(t.db, owner), owner);
    const read = async () => (await t.db.query<{ completed_at: Date | null }>('SELECT completed_at FROM tasks WHERE id = $1', [task]))[0]!.completed_at;
    expect(await read()).toBeNull();
    await t.db.query("UPDATE tasks SET status = 'DONE' WHERE id = $1", [task]);
    expect(await read()).toBeInstanceOf(Date);
    await t.db.query("UPDATE tasks SET status = 'IN_PROGRESS' WHERE id = $1", [task]);
    expect(await read()).toBeNull();
  });

  it('refresh updated_at on every update', async () => {
    const owner = await user();
    const task = await insertTask(await insertOrg(t.db, owner), owner);
    await t.db.query("UPDATE tasks SET updated_at = now() - interval '1 day' WHERE id = $1", [task]);
    await t.db.query("UPDATE tasks SET title = 'Renamed' WHERE id = $1", [task]);
    const [row] = await t.db.query<{ fresh: boolean }>("SELECT updated_at > now() - interval '1 minute' AS fresh FROM tasks WHERE id = $1", [task]);
    expect(row!.fresh).toBe(true);
  });
});

describe('workflows', () => {
  it('reject step order outside 1..20 and duplicate positions', async () => {
    const owner = await user();
    const org = await insertOrg(t.db, owner);
    const wf = await insertWorkflow(org, owner);
    await expectDbError(insertStep(wf, org, 21), PG.CHECK_VIOLATION, 'workflow_steps_order_range');
    await insertStep(wf, org, 1);
    await expectDbError(insertStep(wf, org, 1), PG.UNIQUE_VIOLATION, 'workflow_steps_unique_order');
  });

  it('never let a step or run point at another workspace’s workflow', async () => {
    const a = await user();
    const orgA = await insertOrg(t.db, a);
    const b = await user();
    const orgB = await insertOrg(t.db, b);
    const wfA = await insertWorkflow(orgA, a, 'ACTIVE');
    await expectDbError(insertStep(wfA, orgB, 1), PG.FOREIGN_KEY_VIOLATION, 'workflow_steps_workflow_fk');
    await expectDbError(
      t.db.query('INSERT INTO workflow_runs (organization_id, workflow_id, started_by) VALUES ($1, $2, $3)', [orgB, wfA, b]),
      PG.FOREIGN_KEY_VIOLATION,
      'workflow_runs_workflow_fk',
    );
  });

  it('block deleting a workflow that has runs', async () => {
    const owner = await user();
    const org = await insertOrg(t.db, owner);
    const wf = await insertWorkflow(org, owner, 'ACTIVE');
    await t.db.query('INSERT INTO workflow_runs (organization_id, workflow_id, started_by) VALUES ($1, $2, $3)', [org, wf, owner]);
    await expectDbError(t.db.query('DELETE FROM workflows WHERE id = $1', [wf]), PG.FOREIGN_KEY_VIOLATION, 'workflow_runs_workflow_fk');
  });
});

describe('invitations and sessions', () => {
  it('allow only one open invitation per email per workspace', async () => {
    const owner = await user();
    const org = await insertOrg(t.db, owner);
    const invite = () =>
      t.db.query(
        "INSERT INTO member_invitations (organization_id, email, role, token_hash, invited_by, expires_at) VALUES ($1, 'guest@example.com', 'MEMBER', $2, $3, now() + interval '7 days')",
        [org, sha256(uid()), owner],
      );
    await invite();
    await expectDbError(invite(), PG.UNIQUE_VIOLATION, 'member_invitations_one_open_per_email');
    await t.db.query("UPDATE member_invitations SET revoked_at = now() WHERE organization_id = $1", [org]);
    await expect(invite()).resolves.toBeDefined();
  });

  it('reject an invitation that is both accepted and revoked', async () => {
    const owner = await user();
    const org = await insertOrg(t.db, owner);
    await expectDbError(
      t.db.query(
        "INSERT INTO member_invitations (organization_id, email, role, token_hash, invited_by, expires_at, accepted_at, revoked_at) VALUES ($1, 'x@example.com', 'ADMIN', $2, $3, now() + interval '1 day', now(), now())",
        [org, sha256(uid()), owner],
      ),
      PG.CHECK_VIOLATION,
      'member_invitations_state',
    );
  });

  it('reject a session whose idle expiry is after its absolute expiry', async () => {
    await expectDbError(
      t.db.query("INSERT INTO sessions (token_hash, user_id, expires_at, absolute_expires_at) VALUES ($1, $2, now() + interval '2 days', now() + interval '1 day')", [
        sha256(uid()),
        await user(),
      ]),
      PG.CHECK_VIOLATION,
      'sessions_expiry_order',
    );
  });
});

describe('cascades and blocked deletes', () => {
  it('deleting a workspace removes all of its data but not its users', async () => {
    const owner = await user();
    const member = await user();
    const org = await insertOrg(t.db, owner);
    await addMember(t.db, org, member);
    await t.db.query("INSERT INTO customers (organization_id, name) VALUES ($1, 'C')", [org]);
    const task = await insertTask(org, owner, { assignedTo: member });
    const wf = await insertWorkflow(org, owner, 'ACTIVE');
    const step = await insertStep(wf, org, 1, member);
    const [run] = await t.db.query<{ id: string }>('INSERT INTO workflow_runs (organization_id, workflow_id, started_by) VALUES ($1, $2, $3) RETURNING id', [org, wf, owner]);
    await t.db.query('INSERT INTO workflow_run_tasks (workflow_run_id, workflow_step_id, task_id) VALUES ($1, $2, $3)', [run!.id, step, task]);
    await t.db.query(
      "INSERT INTO member_invitations (organization_id, email, role, token_hash, invited_by, expires_at) VALUES ($1, 'i@example.com', 'MEMBER', $2, $3, now() + interval '1 day')",
      [org, sha256(uid()), owner],
    );
    await t.db.query("INSERT INTO idempotency_keys (organization_id, user_id, operation, key_hash) VALUES ($1, $2, 'launch', $3)", [org, owner, sha256(uid())]);

    await t.db.query('DELETE FROM organizations WHERE id = $1', [org]);

    for (const table of ['organization_memberships', 'customers', 'tasks', 'workflows', 'workflow_runs', 'member_invitations', 'idempotency_keys']) {
      // Include the table name so a failure says which table kept rows.
      expect({ table, rows: await count(t.db, `${table} WHERE organization_id = $1`, [org]) }).toEqual({ table, rows: 0 });
    }
    expect(await count(t.db, 'workflow_steps WHERE workflow_id = $1', [wf])).toBe(0);
    expect(await count(t.db, 'workflow_run_tasks WHERE workflow_run_id = $1', [run!.id])).toBe(0);
    expect(await count(t.db, 'app_users WHERE id = ANY($1::uuid[])', [[owner, member]])).toBe(2);
  });

  it('removing a member unassigns their tasks and workflow steps', async () => {
    const owner = await user();
    const member = await user();
    const org = await insertOrg(t.db, owner);
    await addMember(t.db, org, member);
    const task = await insertTask(org, owner, { assignedTo: member });
    const step = await insertStep(await insertWorkflow(org, owner), org, 1, member);
    await t.db.query('DELETE FROM organization_memberships WHERE organization_id = $1 AND user_id = $2', [org, member]);
    const [row] = await t.db.query<{ task: string | null; step: string | null }>(
      'SELECT (SELECT assigned_to FROM tasks WHERE id = $1) AS task, (SELECT assigned_to FROM workflow_steps WHERE id = $2) AS step',
      [task, step],
    );
    expect(row).toEqual({ task: null, step: null });
    expect(await count(t.db, 'tasks WHERE id = $1', [task])).toBe(1);
  });

  it('deleting a user removes their sessions and memberships', async () => {
    const owner = await user();
    const member = await user();
    const org = await insertOrg(t.db, owner);
    await addMember(t.db, org, member);
    await insertSession(t.db, member);
    await t.db.query('DELETE FROM app_users WHERE id = $1', [member]);
    expect(await count(t.db, 'sessions WHERE user_id = $1', [member])).toBe(0);
    expect(await count(t.db, 'organization_memberships WHERE user_id = $1', [member])).toBe(0);
  });

  it('refuses to delete a user who still created data (no cascade on created_by)', async () => {
    const owner = await user();
    await insertTask(await insertOrg(t.db, owner), owner);
    await expectDbError(t.db.query('DELETE FROM app_users WHERE id = $1', [owner]), PG.FOREIGN_KEY_VIOLATION);
  });

  it('deleting a task keeps the run link but marks the task as missing', async () => {
    const owner = await user();
    const org = await insertOrg(t.db, owner);
    const task = await insertTask(org, owner);
    const wf = await insertWorkflow(org, owner, 'ACTIVE');
    const step = await insertStep(wf, org, 1);
    const [run] = await t.db.query<{ id: string }>('INSERT INTO workflow_runs (organization_id, workflow_id, started_by) VALUES ($1, $2, $3) RETURNING id', [org, wf, owner]);
    await t.db.query('INSERT INTO workflow_run_tasks (workflow_run_id, workflow_step_id, task_id) VALUES ($1, $2, $3)', [run!.id, step, task]);
    await t.db.query('DELETE FROM tasks WHERE id = $1', [task]);
    const [link] = await t.db.query<{ task_id: string | null }>('SELECT task_id FROM workflow_run_tasks WHERE workflow_run_id = $1', [run!.id]);
    expect(link).toEqual({ task_id: null });
  });
});
