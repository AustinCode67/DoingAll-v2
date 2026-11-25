// Every route in shared/permissions.ts x every actor (anonymous, outsider, member, admin, owner),
// plus one invalid request per route that takes input.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { can, ROUTE_PERMISSIONS, type Level } from '../../../shared/permissions';
import { bcryptHash, insertOrg, insertUser, sha256, uid } from '../support/fixtures';
import { createTestApp, type TestApp } from '../support/test-app';
import { createWorld, type Actor, type World } from '../support/world';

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

interface Call {
  path: string;
  json?: unknown;
  headers?: Record<string, string>;
}
interface Case {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  route: string; // as in ROUTE_PERMISSIONS
  success: number;
  prepare: (actor: Actor) => Promise<Call>;
  /** An invalid request (sent by the owner) and the status it must get. */
  invalid?: () => Promise<Call & { status: number }>;
  /** Why there is no invalid-input case. */
  noInput?: string;
}

const step = { title: 'Do it', priority: 'LOW' };
const key = () => ({ 'Idempotency-Key': `perm-${randomUUID()}` });

const cases = (): Case[] => {
  const b = () => w.base;
  return [
    { method: 'GET', route: '/organizations', success: 200, prepare: async () => ({ path: '/api/v1/organizations' }), noInput: 'no parameters' },
    {
      method: 'POST', route: '/organizations', success: 201,
      prepare: async () => ({ path: '/api/v1/organizations', json: { name: `Org ${uid()}`, industry: 'EDUCATION' } }),
      invalid: async () => ({ path: '/api/v1/organizations', json: { name: '', industry: 'EDUCATION' }, status: 400 }),
    },
    { method: 'GET', route: '/organizations/:orgId', success: 200, prepare: async () => ({ path: b() }), noInput: 'id only (malformed id = 404)' },
    {
      method: 'PUT', route: '/organizations/:orgId', success: 200,
      prepare: async () => ({ path: b(), json: { name: 'Acme Test Co', industry: 'RETAIL', description: null } }),
      invalid: async () => ({ path: b(), json: { name: 'Acme', industry: 'SPACE_TRAVEL' }, status: 400 }),
    },
    { method: 'GET', route: '/organizations/:orgId/dashboard', success: 200, prepare: async () => ({ path: `${b()}/dashboard` }), noInput: 'no parameters' },
    { method: 'GET', route: '/organizations/:orgId/reports', success: 200, prepare: async () => ({ path: `${b()}/reports` }), noInput: 'no parameters' },

    {
      method: 'GET', route: '/organizations/:orgId/customers', success: 200,
      prepare: async () => ({ path: `${b()}/customers?status=LEAD&q=fix&page=1&pageSize=10` }),
      invalid: async () => ({ path: `${b()}/customers?pageSize=0`, status: 400 }),
    },
    {
      method: 'GET', route: '/organizations/:orgId/customers/:customerId', success: 200,
      prepare: async () => ({ path: `${b()}/customers/${await w.make.customer()}` }),
      invalid: async () => ({ path: `${b()}/customers/not-a-uuid`, status: 404 }),
    },
    {
      method: 'POST', route: '/organizations/:orgId/customers', success: 201,
      prepare: async () => ({ path: `${b()}/customers`, json: { name: 'New Co', status: 'LEAD', email: 'Sales@Example.com' } }),
      invalid: async () => ({ path: `${b()}/customers`, json: { name: '  ', status: 'LEAD' }, status: 400 }),
    },
    {
      method: 'PUT', route: '/organizations/:orgId/customers/:customerId', success: 200,
      prepare: async () => ({ path: `${b()}/customers/${await w.make.customer()}`, json: { name: 'Renamed', status: 'ACTIVE' } }),
      invalid: async () => ({ path: `${b()}/customers/${await w.make.customer()}`, json: { name: 'X', status: 'VIP' }, status: 400 }),
    },
    {
      method: 'DELETE', route: '/organizations/:orgId/customers/:customerId', success: 204,
      prepare: async () => ({ path: `${b()}/customers/${await w.make.customer()}` }),
      invalid: async () => ({ path: `${b()}/customers/${randomUUID()}`, status: 404 }),
    },

    {
      method: 'GET', route: '/organizations/:orgId/tasks', success: 200,
      prepare: async () => ({ path: `${b()}/tasks?status=TODO&priority=HIGH&assignee=me&overdue=true&sort=due` }),
      invalid: async () => ({ path: `${b()}/tasks?status=BLOCKED`, status: 400 }),
    },
    {
      method: 'GET', route: '/organizations/:orgId/tasks/:taskId', success: 200,
      prepare: async () => ({ path: `${b()}/tasks/${await w.make.task()}` }),
      invalid: async () => ({ path: `${b()}/tasks/123`, status: 404 }),
    },
    {
      method: 'POST', route: '/organizations/:orgId/tasks', success: 201,
      prepare: async () => ({ path: `${b()}/tasks`, json: { title: 'New task', status: 'TODO', priority: 'LOW', assignedTo: w.member.id } }),
      invalid: async () => ({ path: `${b()}/tasks`, json: { title: '', status: 'TODO', priority: 'LOW' }, status: 400 }),
    },
    {
      method: 'PUT', route: '/organizations/:orgId/tasks/:taskId', success: 200,
      prepare: async () => ({ path: `${b()}/tasks/${await w.make.task()}`, json: { title: 'Edited', status: 'IN_PROGRESS', priority: 'URGENT', dueDate: '2026-12-31' } }),
      invalid: async () => ({ path: `${b()}/tasks/${await w.make.task()}`, json: { title: 'x', status: 'TODO', priority: 'LOW', dueDate: 'tomorrow' }, status: 400 }),
    },
    {
      method: 'DELETE', route: '/organizations/:orgId/tasks/:taskId', success: 204,
      prepare: async () => ({ path: `${b()}/tasks/${await w.make.task()}` }),
      invalid: async () => ({ path: `${b()}/tasks/${randomUUID()}`, status: 404 }),
    },
    {
      // The task is assigned to the MEMBER, so the member may change it (v1 rule).
      method: 'PATCH', route: '/organizations/:orgId/tasks/:taskId/status', success: 200,
      prepare: async () => ({ path: `${b()}/tasks/${await w.make.task({ assignedTo: w.member.id })}/status`, json: { status: 'DONE' } }),
      invalid: async () => ({ path: `${b()}/tasks/${await w.make.task()}/status`, json: { status: 'BLOCKED' }, status: 400 }),
    },

    {
      method: 'GET', route: '/organizations/:orgId/workflows', success: 200,
      prepare: async () => ({ path: `${b()}/workflows` }),
      invalid: async () => ({ path: `${b()}/workflows?page=abc`, status: 400 }),
    },
    {
      method: 'GET', route: '/organizations/:orgId/workflows/:workflowId', success: 200,
      prepare: async () => ({ path: `${b()}/workflows/${await w.make.workflow()}` }),
      invalid: async () => ({ path: `${b()}/workflows/nope`, status: 404 }),
    },
    {
      method: 'POST', route: '/organizations/:orgId/workflows', success: 201,
      prepare: async () => ({ path: `${b()}/workflows`, json: { name: 'Flow', steps: [step] } }),
      invalid: async () => ({ path: `${b()}/workflows`, json: { name: 'Flow', steps: [] }, status: 400 }),
    },
    {
      method: 'PUT', route: '/organizations/:orgId/workflows/:workflowId', success: 200,
      prepare: async () => ({ path: `${b()}/workflows/${await w.make.workflow()}`, json: { name: 'Flow v2', steps: [step, { ...step, title: 'Then this' }] } }),
      invalid: async () => ({ path: `${b()}/workflows/${await w.make.workflow()}`, json: { name: 'Flow', steps: Array.from({ length: 21 }, () => step) }, status: 400 }),
    },
    {
      method: 'DELETE', route: '/organizations/:orgId/workflows/:workflowId', success: 204,
      prepare: async () => ({ path: `${b()}/workflows/${await w.make.workflow()}` }),
      invalid: async () => ({ path: `${b()}/workflows/${randomUUID()}`, status: 404 }),
    },
    {
      method: 'POST', route: '/organizations/:orgId/workflows/:workflowId/activate', success: 200,
      prepare: async () => ({ path: `${b()}/workflows/${await w.make.workflow()}/activate` }),
      invalid: async () => ({ path: `${b()}/workflows/${randomUUID()}/activate`, status: 404 }),
    },
    {
      method: 'POST', route: '/organizations/:orgId/workflows/:workflowId/launch', success: 201,
      prepare: async () => ({ path: `${b()}/workflows/${await w.make.workflow('ACTIVE')}/launch`, headers: key() }),
      invalid: async () => ({ path: `${b()}/workflows/${await w.make.workflow('ACTIVE')}/launch`, status: 400 }),
    },

    {
      method: 'GET', route: '/organizations/:orgId/workflow-runs', success: 200,
      prepare: async () => ({ path: `${b()}/workflow-runs` }),
      invalid: async () => ({ path: `${b()}/workflow-runs?workflowId=bad`, status: 400 }),
    },
    {
      method: 'GET', route: '/organizations/:orgId/workflow-runs/:runId', success: 200,
      prepare: async () => ({ path: `${b()}/workflow-runs/${await w.make.run()}` }),
      invalid: async () => ({ path: `${b()}/workflow-runs/${randomUUID()}`, status: 404 }),
    },

    { method: 'GET', route: '/organizations/:orgId/members', success: 200, prepare: async () => ({ path: `${b()}/members` }), noInput: 'no parameters' },
    {
      method: 'PATCH', route: '/organizations/:orgId/members/:userId/role', success: 200,
      prepare: async () => ({ path: `${b()}/members/${await w.make.extraMember()}/role`, json: { role: 'ADMIN' } }),
      invalid: async () => ({ path: `${b()}/members/${await w.make.extraMember()}/role`, json: { role: 'OWNER' }, status: 400 }),
    },
    {
      method: 'DELETE', route: '/organizations/:orgId/members/:userId', success: 204,
      prepare: async () => ({ path: `${b()}/members/${await w.make.extraMember()}` }),
      invalid: async () => ({ path: `${b()}/members/${randomUUID()}`, status: 404 }),
    },
    { method: 'GET', route: '/organizations/:orgId/invitations', success: 200, prepare: async () => ({ path: `${b()}/invitations` }), noInput: 'no parameters' },
    {
      method: 'POST', route: '/organizations/:orgId/invitations', success: 201,
      prepare: async () => ({ path: `${b()}/invitations`, json: { email: `new-${uid()}@example.com`, role: 'MEMBER' } }),
      invalid: async () => ({ path: `${b()}/invitations`, json: { email: 'not-an-email', role: 'MEMBER' }, status: 400 }),
    },
    {
      method: 'DELETE', route: '/organizations/:orgId/invitations/:invitationId', success: 204,
      prepare: async () => ({ path: `${b()}/invitations/${await w.make.invitation()}` }),
      invalid: async () => ({ path: `${b()}/invitations/${randomUUID()}`, status: 404 }),
    },
    {
      method: 'POST', route: '/organizations/:orgId/ai/suggest-workflow', success: 200,
      prepare: async () => ({ path: `${b()}/ai/suggest-workflow`, json: { goal: 'Onboard new retail clients' } }),
      invalid: async () => ({ path: `${b()}/ai/suggest-workflow`, json: { goal: 'hi' }, status: 400 }),
    },
    {
      method: 'POST', route: '/organizations/:orgId/ai/refine-workflow', success: 200,
      prepare: async () => ({ path: `${b()}/ai/refine-workflow`, json: { instruction: 'Make it faster please', workflow: { name: 'Flow', description: 'A flow', steps: [{ title: 'A', description: 'Do A', priority: 'LOW', dueInDays: 4 }] } } }),
      invalid: async () => ({ path: `${b()}/ai/refine-workflow`, json: { instruction: 'Make it faster', workflow: { name: 'Flow', description: 'x', steps: [] } }, status: 400 }),
    },
    {
      method: 'POST', route: '/organizations/:orgId/ai/analyze-workflow', success: 200,
      prepare: async () => ({ path: `${b()}/ai/analyze-workflow`, json: { workflow: { name: 'Flow', description: 'A flow', steps: [{ title: 'A', description: 'Do A', priority: 'LOW', dueInDays: 1 }] } } }),
      invalid: async () => ({ path: `${b()}/ai/analyze-workflow`, json: { workflow: { name: 'Flow', description: 'A flow', steps: [{ title: 'A', description: 'Do A', priority: 'LOW', extra: 1 }] } }, status: 400 }),
    },
    {
      method: 'POST', route: '/organizations/:orgId/ai/business-recommendations', success: 200,
      prepare: async () => ({ path: `${b()}/ai/business-recommendations` }),
      noInput: 'no body (uses the workspace metrics)',
    },
    { method: 'GET', route: '/ai/usage', success: 200, prepare: async () => ({ path: '/api/v1/ai/usage' }), noInput: 'no parameters' },
    {
      // Each signed-in actor accepts an invitation sent to their own email, in a fresh workspace.
      method: 'POST', route: '/invitations/accept', success: 200,
      prepare: async (actor) => {
        const inviter = await insertUser(t.db, { passwordHash: await bcryptHash(t.db) });
        const orgId = await insertOrg(t.db, inviter, `Invite Org ${uid()}`);
        const token = `${uid()}${uid()}${uid()}${uid()}${uid()}abc`.slice(0, 43);
        await t.db.query(
          "INSERT INTO member_invitations (organization_id, email, role, token_hash, invited_by, expires_at) VALUES ($1, $2, 'MEMBER', $3, $4, now() + interval '1 day')",
          [orgId, actor.email ?? `nobody-${uid()}@example.com`, sha256(token), inviter],
        );
        return { path: '/api/v1/invitations/accept', json: { token } };
      },
      invalid: async () => ({ path: '/api/v1/invitations/accept', json: { token: 'too-short' }, status: 400 }),
    },
  ];
};

function expected(c: Case, level: Level, actor: Actor['name']): number {
  if (actor === 'anonymous') return 401;
  if (level === 'signed-in') return c.success;
  if (actor === 'outsider') return 404; // never reveal that the workspace exists
  return can(actor.toUpperCase() as 'OWNER' | 'ADMIN' | 'MEMBER', level) ? c.success : 403;
}

describe('permission matrix', () => {
  it('has a test case for every route in shared/permissions.ts', () => {
    const tested = cases().map((c) => `${c.method} ${c.route}`).sort();
    expect(tested).toEqual(ROUTE_PERMISSIONS.map((r) => `${r.method} ${r.path}`).sort());
  });

  for (const r of ROUTE_PERMISSIONS) {
    it(`${r.method} ${r.path}: requires "${r.level}"`, async () => {
      const c = cases().find((x) => x.method === r.method && x.route === r.path)!;
      const results: Record<string, number> = {};
      const want: Record<string, number> = {};
      for (const actor of w.actors) {
        t.resetLimiters();
        const call = await c.prepare(actor);
        const res = await actor.client.request(call.path, {
          method: c.method,
          ...(call.json !== undefined ? { json: call.json } : {}),
          ...(call.headers ? { headers: call.headers } : {}),
        });
        results[actor.name] = res.status;
        want[actor.name] = expected(c, r.level, actor.name);
      }
      expect(results).toEqual(want);
    });

    const withInput = cases().find((x) => x.method === r.method && x.route === r.path)?.invalid;
    if (!withInput) continue; // routes without input are listed (with the reason) in the test below
    it(`${r.method} ${r.path}: rejects invalid input`, async () => {
      const c = cases().find((x) => x.method === r.method && x.route === r.path)!;
      t.resetLimiters();
      const call = await c.invalid!();
      const res = await w.owner.client.request(call.path, {
        method: c.method,
        ...(call.json !== undefined ? { json: call.json } : {}),
        ...(call.headers ? { headers: call.headers } : {}),
      });
      expect(res.status).toBe(call.status);
    });
  }
});

describe('routes without an invalid-input test', () => {
  it('each states why (they take no body or query input)', () => {
    const exempt = cases()
      .filter((c) => !c.invalid)
      .map((c) => ({ route: `${c.method} ${c.route}`, reason: c.noInput }));
    expect(exempt.every((e) => typeof e.reason === 'string' && e.reason.length > 0)).toBe(true);
    expect(exempt.map((e) => e.route).sort()).toEqual([
      'GET /ai/usage',
      'GET /organizations',
      'GET /organizations/:orgId',
      'GET /organizations/:orgId/dashboard',
      'GET /organizations/:orgId/invitations',
      'GET /organizations/:orgId/members',
      'GET /organizations/:orgId/reports',
      'POST /organizations/:orgId/ai/business-recommendations',
    ]);
  });
});

describe('MEMBER task-status exception (v1 rule)', () => {
  it('a member cannot change a task assigned to someone else, or to nobody', async () => {
    for (const assignedTo of [w.admin.id, null]) {
      const task = await w.make.task({ assignedTo });
      const res = await w.member.client.request(`${w.base}/tasks/${task}/status`, { method: 'PATCH', json: { status: 'DONE' } });
      expect(res.status).toBe(403);
    }
  });

  it('a non-existent task is 404 for everyone', async () => {
    const res = await w.member.client.request(`${w.base}/tasks/${randomUUID()}/status`, { method: 'PATCH', json: { status: 'DONE' } });
    expect(res.status).toBe(404);
  });
});

describe('cross-workspace access (IDOR)', () => {
  it('ids from another workspace are 404 even for that other workspace’s owner', async () => {
    const otherOwner = await insertUser(t.db, { passwordHash: w.hash });
    const otherOrg = await insertOrg(t.db, otherOwner, 'Other Org');
    const foreignCustomer = await w.make.customer(otherOrg);
    const foreignTask = await w.make.task({ orgId: otherOrg });
    // The owner of the main workspace asks for the other workspace's rows through their own workspace.
    expect((await w.owner.client.request(`${w.base}/customers/${foreignCustomer}`)).status).toBe(404);
    expect((await w.owner.client.request(`${w.base}/tasks/${foreignTask}`)).status).toBe(404);
    expect((await w.owner.client.request(`${w.base}/customers/${foreignCustomer}`, { method: 'DELETE' })).status).toBe(404);
    const [still] = await t.db.query<{ n: number }>('SELECT count(*)::int AS n FROM customers WHERE id = $1', [foreignCustomer]);
    expect(still!.n).toBe(1);
  });
});
