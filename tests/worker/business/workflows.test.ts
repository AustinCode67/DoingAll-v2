import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ApiErrorBody, LaunchResult, RunDetail, Workflow } from '../../../shared/api';
import { count } from '../support/fixtures';
import { createTestApp, type TestApp } from '../support/test-app';
import { createWorld, type World } from '../support/world';

let t: TestApp;
let w: World;
beforeAll(async () => {
  t = await createTestApp();
  w = await createWorld(t);
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => t.resetLimiters());

const owner = () => w.owner.client;
const launch = (id: string, key = `k-${randomUUID()}`) =>
  owner().post(`${w.base}/workflows/${id}/launch`, undefined, { headers: { 'Idempotency-Key': key } });

async function createFlow(steps: unknown[]) {
  const res = await owner().post(`${w.base}/workflows`, { name: 'Client onboarding', description: 'Test flow', steps });
  return { res, body: (await res.json()) as Workflow };
}

describe('workflow builder', () => {
  it('creates a DRAFT with ordered steps and assignees', async () => {
    const { res, body } = await createFlow([
      { title: 'Call', priority: 'HIGH', dueInDays: 0, assignedTo: w.member.id },
      { title: 'Quote', description: '  ', priority: 'MEDIUM', dueInDays: 3 },
      { title: 'Kick-off', priority: 'LOW' },
    ]);
    expect(res.status).toBe(201);
    expect(body.status).toBe('DRAFT');
    expect(body.steps.map((s) => [s.stepOrder, s.title, s.dueInDays])).toEqual([[1, 'Call', 0], [2, 'Quote', 3], [3, 'Kick-off', null]]);
    expect(body.steps[0]!.assignee).toEqual({ id: w.member.id, fullName: 'Member Person', email: w.member.email });
    expect(body.steps[1]!.description).toBeNull(); // blank text is stored as NULL
  });

  it('rejects a step assignee who is not a member, and creates nothing', async () => {
    const before = await count(t.db, 'workflows WHERE organization_id = $1', [w.org]);
    const { res, body } = await createFlow([{ title: 'Call', priority: 'HIGH', assignedTo: w.outsider.id }]);
    expect(res.status).toBe(400);
    // createFlow already read the response body (a body can only be read once).
    expect((body as unknown as ApiErrorBody).error.details).toEqual([{ path: 'steps', message: 'Choose a member of this workspace.' }]);
    expect(await count(t.db, 'workflows WHERE organization_id = $1', [w.org])).toBe(before);
  });

  it('edits a DRAFT (replacing all steps) but refuses to edit or delete an ACTIVE workflow', async () => {
    const { body } = await createFlow([{ title: 'A', priority: 'LOW' }, { title: 'B', priority: 'LOW' }]);
    const edited = await owner().request(`${w.base}/workflows/${body.id}`, { method: 'PUT', json: { name: 'Renamed', steps: [{ title: 'Only', priority: 'URGENT' }] } });
    expect(edited.status).toBe(200);
    expect(((await edited.json()) as Workflow).steps.map((s) => s.title)).toEqual(['Only']);

    expect((await owner().post(`${w.base}/workflows/${body.id}/activate`)).status).toBe(200);
    const again = await owner().request(`${w.base}/workflows/${body.id}`, { method: 'PUT', json: { name: 'Nope', steps: [{ title: 'X', priority: 'LOW' }] } });
    expect(again.status).toBe(409);
    expect((await owner().request(`${w.base}/workflows/${body.id}`, { method: 'DELETE' })).status).toBe(409);
    // The refused edit changed nothing.
    const now = (await (await owner().request(`${w.base}/workflows/${body.id}`)).json()) as Workflow;
    expect(now.name).toBe('Renamed');
    expect(now.steps.map((s) => s.title)).toEqual(['Only']);
  });
});

describe('launch', () => {
  it('requires the workflow to be ACTIVE', async () => {
    const { body } = await createFlow([{ title: 'A', priority: 'LOW' }]);
    const res = await launch(body.id);
    expect(res.status).toBe(409);
    expect(((await res.json()) as ApiErrorBody).error.message).toMatch(/Activate/);
  });

  it('creates one TODO task per step, linked to the run, with due dates from today', async () => {
    const id = await w.make.workflow('ACTIVE', 3); // step i is due in i days
    const res = await launch(id);
    expect(res.status).toBe(201);
    const result = (await res.json()) as LaunchResult;
    expect(result).toMatchObject({ workflowId: id, tasksCreated: 3 });

    const detail = (await (await owner().request(`${w.base}/workflow-runs/${result.runId}`)).json()) as RunDetail;
    expect(detail.run).toMatchObject({ totalTasks: 3, todoTasks: 3, progressPercent: 0, status: 'NOT_STARTED' });
    expect(detail.tasks.map((x) => x.stepOrder)).toEqual([1, 2, 3]);
    const [today] = await t.db.query<{ d: string }>("SELECT (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date::text AS d");
    const plus = (days: number) => new Date(Date.parse(`${today!.d}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
    expect(detail.tasks.map((x) => x.task?.dueDate)).toEqual([plus(1), plus(2), plus(3)]);
    expect(detail.tasks[0]!.task?.assignee?.id).toBe(w.member.id);
  });

  it('returns the same result for a repeated Idempotency-Key and creates nothing new', async () => {
    const id = await w.make.workflow('ACTIVE', 2);
    const key = `same-key-${randomUUID()}`;
    const first = await launch(id, key);
    const tasksAfterFirst = await count(t.db, 'tasks WHERE organization_id = $1', [w.org]);
    const second = await launch(id, key);
    expect(second.status).toBe(201);
    expect(second.headers.get('idempotent-replayed')).toBe('true');
    expect(await second.json()).toEqual(await first.json());
    expect(await count(t.db, 'tasks WHERE organization_id = $1', [w.org])).toBe(tasksAfterFirst);
    expect(await count(t.db, 'workflow_runs WHERE workflow_id = $1', [id])).toBe(1);

    // A different key is a new, intentional launch.
    expect((await launch(id)).status).toBe(201);
    expect(await count(t.db, 'workflow_runs WHERE workflow_id = $1', [id])).toBe(2);
  });

  it('handles two identical requests at the same time: one run only', async () => {
    const id = await w.make.workflow('ACTIVE', 2);
    const key = `race-${randomUUID()}`;
    const [a, b] = await Promise.all([launch(id, key), launch(id, key)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(await a.json()).toEqual(await b.json());
    expect(await count(t.db, 'workflow_runs WHERE workflow_id = $1', [id])).toBe(1);
  });

  it('is atomic: if any part fails, no run, task, link or idempotency record remains', async () => {
    const id = await w.make.workflow('ACTIVE', 3);
    const before = {
      runs: await count(t.db, 'workflow_runs'),
      tasks: await count(t.db, 'tasks'),
      keys: await count(t.db, 'idempotency_keys'),
    };
    // Make the run-task link insert of the launch statement fail.
    await t.pg.exec(`
      CREATE FUNCTION test_fail_links() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'simulated failure'; END $$;
      CREATE TRIGGER test_fail_links BEFORE INSERT ON workflow_run_tasks FOR EACH ROW EXECUTE FUNCTION test_fail_links();`);
    try {
      const res = await launch(id);
      expect(res.status).toBe(500);
    } finally {
      await t.pg.exec('DROP TRIGGER test_fail_links ON workflow_run_tasks; DROP FUNCTION test_fail_links();');
    }
    expect({
      runs: await count(t.db, 'workflow_runs'),
      tasks: await count(t.db, 'tasks'),
      keys: await count(t.db, 'idempotency_keys'),
    }).toEqual(before);
    // And it works once the fault is gone.
    expect((await launch(id)).status).toBe(201);
  });

  it('requires a well-formed Idempotency-Key header', async () => {
    const id = await w.make.workflow('ACTIVE', 1);
    const variants: Record<string, string>[] = [{}, { 'Idempotency-Key': 'short' }, { 'Idempotency-Key': 'has spaces in it, not allowed' }];
    for (const headers of variants) {
      const res = await owner().post(`${w.base}/workflows/${id}/launch`, undefined, { headers });
      expect(res.status).toBe(400);
    }
  });
});

describe('workflow runs', () => {
  it('derive progress from the current status of the linked tasks', async () => {
    const id = await w.make.workflow('ACTIVE', 4);
    const { runId } = (await (await launch(id)).json()) as LaunchResult;
    const tasks = ((await (await owner().request(`${w.base}/workflow-runs/${runId}`)).json()) as RunDetail).tasks.map((x) => x.task!.id);

    await owner().request(`${w.base}/tasks/${tasks[0]}/status`, { method: 'PATCH', json: { status: 'DONE' } });
    await owner().request(`${w.base}/tasks/${tasks[1]}/status`, { method: 'PATCH', json: { status: 'IN_PROGRESS' } });
    let run = ((await (await owner().request(`${w.base}/workflow-runs/${runId}`)).json()) as RunDetail).run;
    expect(run).toMatchObject({ doneTasks: 1, inProgressTasks: 1, todoTasks: 2, progressPercent: 25, status: 'IN_PROGRESS' });

    for (const task of tasks) await owner().request(`${w.base}/tasks/${task}/status`, { method: 'PATCH', json: { status: 'DONE' } });
    run = ((await (await owner().request(`${w.base}/workflow-runs/${runId}`)).json()) as RunDetail).run;
    expect(run).toMatchObject({ progressPercent: 100, status: 'COMPLETED' });

    // Deleting a run's task marks that step as missing.
    await owner().request(`${w.base}/tasks/${tasks[3]}`, { method: 'DELETE' });
    const detail = (await (await owner().request(`${w.base}/workflow-runs/${runId}`)).json()) as RunDetail;
    expect(detail.run).toMatchObject({ missingTasks: 1, status: 'NEEDS_ATTENTION' });
    expect(detail.tasks[3]).toEqual({ stepOrder: 4, stepTitle: 'Step 4', task: null });
  });

  it('lists runs newest first, filtered by workflow, with pagination', async () => {
    const id = await w.make.workflow('ACTIVE', 1);
    await launch(id);
    await launch(id);
    const res = await owner().request(`${w.base}/workflow-runs?workflowId=${id}&pageSize=1`);
    const page = (await res.json()) as { items: unknown[]; total: number; pageSize: number };
    expect(page).toMatchObject({ total: 2, pageSize: 1 });
    expect(page.items).toHaveLength(1);
  });
});
