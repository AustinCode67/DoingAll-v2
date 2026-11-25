import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AcceptInvitationResponse, ApiErrorBody, CreatedInvitation, Invitation, Member, SessionResponse } from '../../../shared/api';
import { count, sha256, uid } from '../support/fixtures';
import { createTestApp, type TestApp } from '../support/test-app';
import { createWorld, PASSWORD, type World } from '../support/world';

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

const code = async (res: Response) => ((await res.json()) as ApiErrorBody).error.code;

async function newAccount(email = `joiner-${uid()}@example.com`) {
  const client = t.client();
  const res = await client.post('/api/v1/auth/register', { fullName: 'New Joiner', email, password: PASSWORD });
  return { client, email, id: ((await res.json()) as SessionResponse).user.id };
}

async function invite(email: string, role: 'ADMIN' | 'MEMBER' = 'MEMBER') {
  const res = await w.owner.client.post(`${w.base}/invitations`, { email, role });
  return { res, body: (await res.json()) as CreatedInvitation };
}

describe('members', () => {
  it('lists members owner first, with roles', async () => {
    const res = await w.member.client.request(`${w.base}/members`);
    const { items } = (await res.json()) as { items: Member[] };
    expect(items.map((m) => m.role).slice(0, 3)).toEqual(['OWNER', 'ADMIN', 'MEMBER']);
  });

  it('owner can promote a member, but nobody can change or remove the OWNER', async () => {
    const extra = await w.make.extraMember();
    const res = await w.owner.client.request(`${w.base}/members/${extra}/role`, { method: 'PATCH', json: { role: 'ADMIN' } });
    expect(((await res.json()) as Member).role).toBe('ADMIN');

    const self = await w.owner.client.request(`${w.base}/members/${w.owner.id}/role`, { method: 'PATCH', json: { role: 'MEMBER' } });
    expect(self.status).toBe(403);
    expect((await w.owner.client.request(`${w.base}/members/${w.owner.id}`, { method: 'DELETE' })).status).toBe(403);
  });

  it('removing a member unassigns their tasks but keeps the tasks', async () => {
    const extra = await w.make.extraMember();
    const task = await w.make.task({ assignedTo: extra });
    expect((await w.owner.client.request(`${w.base}/members/${extra}`, { method: 'DELETE' })).status).toBe(204);
    const [row] = await t.db.query<{ assigned_to: string | null }>('SELECT assigned_to FROM tasks WHERE id = $1', [task]);
    expect(row).toEqual({ assigned_to: null });
  });
});

describe('invitations', () => {
  it('returns a copyable link once and stores only the SHA-256 of the token', async () => {
    const email = `guest-${uid()}@example.com`;
    const { res, body } = await invite(email, 'ADMIN');
    expect(res.status).toBe(201);
    expect(body).toMatchObject({ email, role: 'ADMIN', status: 'PENDING' });
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(body.inviteUrl).toBe(`${t.env.APP_ORIGIN}/join#token=${body.token}`);

    const [row] = await t.db.query<{ token_hash: string }>('SELECT token_hash FROM member_invitations WHERE id = $1', [body.id]);
    expect(row!.token_hash).toBe(sha256(body.token));
    // The list never shows the token again.
    const list = await (await w.owner.client.request(`${w.base}/invitations`)).text();
    expect(list).not.toContain(body.token);
    expect(list).not.toContain(row!.token_hash);
  });

  it('refuses a second pending invitation for the same email, and inviting an existing member', async () => {
    const email = `twice-${uid()}@example.com`;
    await invite(email);
    expect((await invite(email)).res.status).toBe(409);
    expect((await invite(w.member.email!)).res.status).toBe(409);
  });

  it('allows re-inviting once the earlier invitation expired (and shows it as EXPIRED)', async () => {
    const email = `late-${uid()}@example.com`;
    const first = await invite(email);
    await t.db.query("UPDATE member_invitations SET created_at = now() - interval '9 days', expires_at = now() - interval '2 days' WHERE id = $1", [first.body.id]);
    expect((await invite(email)).res.status).toBe(201);
    const { items } = (await (await w.owner.client.request(`${w.base}/invitations`)).json()) as { items: Invitation[] };
    expect(items.find((i) => i.id === first.body.id)?.status).toBe('EXPIRED');
  });

  it('accepting joins the workspace with the invited role, exactly once', async () => {
    const joiner = await newAccount();
    const { body } = await invite(joiner.email.toUpperCase(), 'ADMIN'); // email is normalized
    const res = await joiner.client.post('/api/v1/invitations/accept', { token: body.token });
    expect(res.status).toBe(200);
    expect(((await res.json()) as AcceptInvitationResponse).workspace).toMatchObject({ id: w.org, role: 'ADMIN' });
    expect((await joiner.client.request(`${w.base}/members`)).status).toBe(200);

    const reuse = await joiner.client.post('/api/v1/invitations/accept', { token: body.token });
    expect(reuse.status).toBe(409);
    const { items } = (await (await w.owner.client.request(`${w.base}/invitations`)).json()) as { items: Invitation[] };
    expect(items.find((i) => i.id === body.id)?.status).toBe('ACCEPTED');
  });

  it('requires the signed-in email to match (consent), and refuses expired or revoked links', async () => {
    const intended = `intended-${uid()}@example.com`;
    const { body } = await invite(intended);
    const stranger = await newAccount();
    const wrong = await stranger.client.post('/api/v1/invitations/accept', { token: body.token });
    expect(wrong.status).toBe(403);
    expect(await count(t.db, 'organization_memberships WHERE organization_id = $1 AND user_id = $2', [w.org, stranger.id])).toBe(0);

    const expiredFor = await newAccount();
    const expired = await invite(expiredFor.email);
    await t.db.query("UPDATE member_invitations SET created_at = now() - interval '8 days', expires_at = now() - interval '1 day' WHERE id = $1", [expired.body.id]);
    const gone = await expiredFor.client.post('/api/v1/invitations/accept', { token: expired.body.token });
    expect(gone.status).toBe(410);
    expect(await code(gone)).toBe('INVITATION_EXPIRED');

    const revokedFor = await newAccount();
    const revoked = await invite(revokedFor.email);
    expect((await w.owner.client.request(`${w.base}/invitations/${revoked.body.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await revokedFor.client.post('/api/v1/invitations/accept', { token: revoked.body.token })).status).toBe(409);

    const unknown = await stranger.client.post('/api/v1/invitations/accept', { token: 'A'.repeat(43) });
    expect(unknown.status).toBe(404);
  });

  it('demo accounts cannot join, and nobody can join a demo workspace', async () => {
    const demo = t.client();
    const started = (await (await demo.post('/api/v1/demo/start')).json()) as SessionResponse;
    const demoOrg = started.workspaces[0]!.id;

    // A demo owner can create an invite link (part of the demo tour)...
    const link = await demo.post(`/api/v1/organizations/${demoOrg}/invitations`, { email: `friend-${uid()}@example.com`, role: 'MEMBER' });
    expect(link.status).toBe(201);
    const { token, email } = (await link.json()) as CreatedInvitation;
    // ...but a real account cannot use it to join the demo workspace.
    const friend = await newAccount(email);
    expect((await friend.client.post('/api/v1/invitations/accept', { token })).status).toBe(403);

    // And a demo account cannot accept invitations at all.
    const { body } = await invite(started.user.email);
    expect((await demo.post('/api/v1/invitations/accept', { token: body.token })).status).toBe(403);
  });
});
