// Opt-in: `npm.cmd run test:neon`. The real app (Node) against the Neon dev branch over HTTP:
// one demo journey through the business API. Removes everything it creates.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { CreatedInvitation, CustomerPage, Dashboard, LaunchResult, Member, Report, RunDetail, SessionResponse, Task, Workflow } from '../../shared/api';
import { readDatabaseUrl } from '../../scripts/lib/env.ts';
import { createApp } from '../../worker/app';
import { createNeonDb } from '../../worker/db/neon';
import { testEnv } from '../worker/helpers';
import { FakeRateLimiter, TestClient } from '../worker/support/test-app';

const db = createNeonDb(readDatabaseUrl('.dev.vars'), { timeoutMs: 20_000 });
const env = testEnv({
  AUTH_LIMITER: new FakeRateLimiter(100),
  DEMO_LIMITER: new FakeRateLimiter(100),
  API_LIMITER: new FakeRateLimiter(1000),
  AI_LIMITER: new FakeRateLimiter(100),
});
const client = new TestClient(createApp({ getDb: () => db }), env);

describe('business API on Neon (dev branch)', () => {
  it('runs a demo journey end to end', async () => {
    const started = await client.post('/api/v1/demo/start');
    expect(started.status).toBe(201);
    const session = (await started.json()) as SessionResponse;
    const orgId = session.workspaces[0]!.id;
    const base = `/api/v1/organizations/${orgId}`;
    try {
      const dash = (await (await client.request(`${base}/dashboard`)).json()) as Dashboard;
      expect(dash.tasksByStatus).toEqual({ TODO: 6, IN_PROGRESS: 5, DONE: 14 });

      const report = (await (await client.request(`${base}/reports`)).json()) as Report;
      expect(report.metrics.tasksTotal).toBe(25);

      const customers = (await (await client.request(`${base}/customers?q=lim&pageSize=5`)).json()) as CustomerPage;
      expect(customers.items.map((c) => c.name)).toContain('Ethan Lim');

      const members = ((await (await client.request(`${base}/members`)).json()) as { items: Member[] }).items;
      const teammate = members.find((m) => m.role === 'MEMBER')!;
      const task = (await (await client.post(`${base}/tasks`, { title: 'Neon check', status: 'TODO', priority: 'HIGH', dueDate: '2026-12-31', assignedTo: teammate.id })).json()) as Task;
      expect(task).toMatchObject({ dueDate: '2026-12-31', assignee: { id: teammate.id } });

      const flow = (await (await client.post(`${base}/workflows`, { name: 'Neon flow', steps: [{ title: 'One', priority: 'LOW', dueInDays: 2 }, { title: 'Two', priority: 'HIGH' }] })).json()) as Workflow;
      expect((await client.post(`${base}/workflows/${flow.id}/activate`)).status).toBe(200);
      const key = `neon-${randomUUID()}`;
      const first = (await (await client.post(`${base}/workflows/${flow.id}/launch`, undefined, { headers: { 'Idempotency-Key': key } })).json()) as LaunchResult;
      const again = await client.post(`${base}/workflows/${flow.id}/launch`, undefined, { headers: { 'Idempotency-Key': key } });
      expect(again.headers.get('idempotent-replayed')).toBe('true');
      expect(await again.json()).toEqual(first);

      const run = (await (await client.request(`${base}/workflow-runs/${first.runId}`)).json()) as RunDetail;
      expect(run.run).toMatchObject({ totalTasks: 2, status: 'NOT_STARTED' });
      expect(run.tasks.map((x) => x.stepTitle)).toEqual(['One', 'Two']);

      const invite = await client.post(`${base}/invitations`, { email: `neon-friend-${randomUUID().slice(0, 6)}@example.com`, role: 'MEMBER' });
      expect(((await invite.json()) as CreatedInvitation).inviteUrl).toContain('/join#token=');
    } finally {
      // Expire this demo and let the cron function remove it.
      await db.transaction([
        { text: "UPDATE organizations SET demo_expires_at = now() - interval '1 second' WHERE created_by = $1", params: [session.user.id] },
        {
          text: "UPDATE app_users SET demo_expires_at = now() - interval '1 second' WHERE id = $1 OR id IN (SELECT user_id FROM organization_memberships WHERE organization_id = $2)",
          params: [session.user.id, orgId],
        },
      ]);
      await db.query('SELECT * FROM cleanup_expired()');
    }
    const [left] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM app_users WHERE id = $1', [session.user.id]);
    expect(left!.n).toBe(0);
  });
});
