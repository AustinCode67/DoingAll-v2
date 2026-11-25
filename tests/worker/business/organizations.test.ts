import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { METRIC_KEYS, type ApiErrorBody, type Dashboard, type Report, type SessionResponse, type Workspace, type WorkspaceSummary } from '../../../shared/api';
import { insertOrg } from '../support/fixtures';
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

describe('workspaces', () => {
  it('create makes you OWNER; the list shows only your workspaces', async () => {
    const res = await w.member.client.post('/api/v1/organizations', { name: '  Side Project  ', industry: 'IT_TECHNOLOGY' });
    expect(res.status).toBe(201);
    const created = (await res.json()) as WorkspaceSummary;
    expect(created).toMatchObject({ name: 'Side Project', role: 'OWNER', isDemo: false });

    const { items } = (await (await w.member.client.request('/api/v1/organizations')).json()) as { items: WorkspaceSummary[] };
    expect(items.map((i) => [i.name, i.role]).sort()).toEqual([['Acme Test Co', 'MEMBER'], ['Side Project', 'OWNER']]);
  });

  it('settings: get and update the profile', async () => {
    const res = await w.admin.client.request(w.base, { method: 'PUT', json: { name: 'Acme Test Co', industry: 'LOGISTICS', description: '  Moving things  ' } });
    expect(res.status).toBe(200);
    const ws = (await (await w.member.client.request(w.base)).json()) as Workspace;
    expect(ws).toMatchObject({ industry: 'LOGISTICS', description: 'Moving things', role: 'MEMBER', memberCount: 3, isDemo: false });
  });

  it('caps workspaces per user at 20', async () => {
    for (let i = 0; i < 20; i++) await insertOrg(t.db, w.outsider.id!, `Bulk ${i}`);
    const res = await w.outsider.client.post('/api/v1/organizations', { name: 'One too many', industry: 'OTHER' });
    expect(res.status).toBe(409);
    expect(((await res.json()) as ApiErrorBody).error.code).toBe('LIMIT_REACHED');
  });

  it('caps customers per workspace at 1000', async () => {
    await t.db.query("INSERT INTO customers (organization_id, name) SELECT $1, 'Bulk ' || g FROM generate_series(1, 1000) g", [w.org]);
    const res = await w.owner.client.post(`${w.base}/customers`, { name: 'Overflow', status: 'LEAD' });
    expect(res.status).toBe(409);
    await t.db.query("DELETE FROM customers WHERE organization_id = $1 AND name LIKE 'Bulk %'", [w.org]);
  });

  it('a demo user’s new workspace is a demo workspace with the same expiry', async () => {
    const demo = t.client();
    const started = (await (await demo.post('/api/v1/demo/start')).json()) as SessionResponse;
    const created = (await (await demo.post('/api/v1/organizations', { name: 'Demo extra', industry: 'OTHER' })).json()) as WorkspaceSummary;
    expect(created.isDemo).toBe(true);
    const ws = (await (await demo.request(`/api/v1/organizations/${created.id}`)).json()) as Workspace;
    expect(ws.demoExpiresAt && Date.parse(ws.demoExpiresAt)).toBe(Date.parse(started.user.demoExpiresAt!));
  });
});

describe('dashboard and reports on the seeded demo workspace', () => {
  let demo: ReturnType<TestApp['client']>;
  let base = '';
  beforeAll(async () => {
    demo = t.client();
    const started = (await (await demo.post('/api/v1/demo/start', undefined, { ip: '192.0.2.77' })).json()) as SessionResponse;
    base = `/api/v1/organizations/${started.workspaces[0]!.id}`;
  });

  it('dashboard KPIs match the seed (25 tasks: 6 TODO, 5 IN_PROGRESS, 14 DONE)', async () => {
    const d = (await (await demo.request(`${base}/dashboard`)).json()) as Dashboard;
    expect(d.kpis).toEqual({ openTasks: 11, overdueTasks: 3, doneLast7Days: 4, leads: 4, activeCustomers: 6, runningWorkflows: 0 });
    expect(d.tasksByStatus).toEqual({ TODO: 6, IN_PROGRESS: 5, DONE: 14 });
    expect(d.recentActivity).toHaveLength(8);
    const times = d.recentActivity.map((a) => Date.parse(a.at));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it('reports return exactly the 13 v1 metric keys with the seeded values', async () => {
    const r = (await (await demo.request(`${base}/reports`)).json()) as Report;
    expect(Object.keys(r.metrics).sort()).toEqual([...METRIC_KEYS].sort());
    expect(r.metrics).toEqual({
      tasksTotal: 25,
      tasksDone: 14,
      tasksOverdue: 3,
      tasksInProgress: 5,
      tasksUnassignedOpen: 1,
      tasksUrgentOpen: 2,
      customersTotal: 12,
      customersLeads: 4,
      workflowRunsTotal: 2,
      workflowRunsIncomplete: 0,
      workflowRunsMissingTasks: 0,
      workflowLinkedTasksTotal: 10,
      workflowLinkedTasksDone: 10,
    });
    expect(Number.isNaN(Date.parse(r.generatedAt))).toBe(false);
  });
});
