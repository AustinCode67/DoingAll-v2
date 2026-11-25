// A workspace with an OWNER, ADMIN and MEMBER (real accounts with real sessions), an
// OUTSIDER who has their own workspace, and an anonymous visitor.
import { randomUUID } from 'node:crypto';
import type { SessionResponse, WorkspaceSummary } from '../../../shared/api';
import { addMember, bcryptHash, insertUser, sha256, uid } from './fixtures';
import type { TestApp, TestClient } from './test-app';

export const PASSWORD = 'correct horse battery';

export interface Actor {
  name: 'anonymous' | 'outsider' | 'member' | 'admin' | 'owner';
  client: TestClient;
  id: string | null;
  email: string | null;
}

export async function createWorld(t: TestApp) {
  const account = async (name: Actor['name']): Promise<Actor> => {
    const client = t.client();
    const email = `${name}-${uid()}@example.com`;
    const res = await client.post('/api/v1/auth/register', { fullName: `${name[0]!.toUpperCase()}${name.slice(1)} Person`, email, password: PASSWORD });
    if (res.status !== 201) throw new Error(`register ${name}: ${res.status}`);
    return { name, client, id: ((await res.json()) as SessionResponse).user.id, email };
  };
  t.resetLimiters();
  const owner = await account('owner');
  const admin = await account('admin');
  const member = await account('member');
  const outsider = await account('outsider');
  const anonymous: Actor = { name: 'anonymous', client: t.client(), id: null, email: null };

  const created = await owner.client.post('/api/v1/organizations', { name: 'Acme Test Co', industry: 'RETAIL', description: 'Fictional' });
  const org = ((await created.json()) as WorkspaceSummary).id;
  await addMember(t.db, org, admin.id!, 'ADMIN');
  await addMember(t.db, org, member.id!, 'MEMBER');
  await outsider.client.post('/api/v1/organizations', { name: 'Elsewhere Ltd', industry: 'OTHER' });

  const hash = await bcryptHash(t.db);
  const db = t.db;

  /** Fresh rows for one test call, created directly in SQL. */
  const make = {
    async customer(orgId = org) {
      const [r] = await db.query<{ id: string }>("INSERT INTO customers (organization_id, name, status) VALUES ($1, 'Fixture Customer', 'LEAD') RETURNING id", [orgId]);
      return r!.id;
    },
    async task(opts: { assignedTo?: string | null; status?: string; dueDate?: string | null; priority?: string; orgId?: string } = {}) {
      const [r] = await db.query<{ id: string }>(
        `INSERT INTO tasks (organization_id, title, status, priority, due_date, assigned_to, created_by)
         VALUES ($1, 'Fixture task', $2, $3, $4, $5, $6) RETURNING id`,
        [opts.orgId ?? org, opts.status ?? 'TODO', opts.priority ?? 'MEDIUM', opts.dueDate ?? null, opts.assignedTo ?? null, owner.id],
      );
      return r!.id;
    },
    async workflow(status: 'DRAFT' | 'ACTIVE' = 'DRAFT', steps = 2) {
      const [r] = await db.query<{ id: string }>(
        "INSERT INTO workflows (organization_id, name, status, created_by) VALUES ($1, 'Fixture flow', $2, $3) RETURNING id",
        [org, status, owner.id],
      );
      for (let i = 1; i <= steps; i++) {
        await db.query(
          "INSERT INTO workflow_steps (workflow_id, organization_id, step_order, title, priority, due_in_days, assigned_to) VALUES ($1, $2, $3, $4, 'HIGH', $5, $6)",
          [r!.id, org, i, `Step ${i}`, i, i === 1 ? member.id : null],
        );
      }
      return r!.id;
    },
    async run() {
      const wf = await make.workflow('ACTIVE');
      const res = await owner.client.post(`/api/v1/organizations/${org}/workflows/${wf}/launch`, undefined, {
        headers: { 'Idempotency-Key': `fixture-${randomUUID()}` },
      });
      return ((await res.json()) as { runId: string }).runId;
    },
    async extraMember(role: 'ADMIN' | 'MEMBER' = 'MEMBER') {
      const id = await insertUser(db, { passwordHash: hash });
      await addMember(db, org, id, role);
      return id;
    },
    async invitation(email = `invitee-${uid()}@example.com`, orgId = org, inviter = owner.id) {
      const [r] = await db.query<{ id: string }>(
        "INSERT INTO member_invitations (organization_id, email, role, token_hash, invited_by, expires_at) VALUES ($1, $2, 'MEMBER', $3, $4, now() + interval '7 days') RETURNING id",
        [orgId, email, sha256(uid()), inviter],
      );
      return r!.id;
    },
  };

  return { org, base: `/api/v1/organizations/${org}`, owner, admin, member, outsider, anonymous, actors: [anonymous, outsider, member, admin, owner], make, hash };
}

export type World = Awaited<ReturnType<typeof createWorld>>;
