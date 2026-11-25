import { Hono } from 'hono';
import type { AcceptInvitationResponse, CreatedInvitation, Invitation, Member, Role, WorkspaceSummary } from '../../shared/api';
import { acceptInvitationSchema, invitationSchema, roleSchema } from '../../shared/schemas/business';
import { DbError, PG } from '../db/types';
import { randomToken, sha256Hex } from '../lib/crypto';
import { ApiError } from '../lib/errors';
import { pathId } from '../lib/query';
import { CAPS, limitReached, notFound } from '../lib/sql';
import { parseBody } from '../lib/validate';
import { allow } from '../middleware/org';
import { requireSession } from '../middleware/session';
import type { AppEnv } from '../types';

// ---------------------------------------------------------------------------
// Members: /organizations/:orgId/members
// ---------------------------------------------------------------------------
export const memberRoutes = new Hono<AppEnv>();

memberRoutes.get('/', allow('read'), async (c) => {
  const [row] = await c.var.db.query<{ members: Member[] }>(
    `SELECT coalesce(json_agg(json_build_object('id', u.id, 'fullName', u.full_name, 'email', u.email,
                                                'role', m.role, 'joinedAt', m.joined_at)
                     ORDER BY CASE m.role WHEN 'OWNER' THEN 0 WHEN 'ADMIN' THEN 1 ELSE 2 END, lower(u.full_name)), '[]'::json) AS members
     FROM organization_memberships m JOIN app_users u ON u.id = m.user_id
     WHERE m.organization_id = $1`,
    [c.get('org').id],
  );
  return c.json({ items: row!.members });
});

const OWNER_PROTECTED = 'The workspace owner cannot be changed or removed.';

memberRoutes.patch('/:userId/role', allow('owner'), async (c) => {
  const userId = pathId(c, 'userId', 'Member');
  const { role } = await parseBody(c, roleSchema);
  const [row] = await c.var.db.query<{ current: Role | null; member: Member | null }>(
    `WITH target AS (SELECT user_id, role FROM organization_memberships WHERE organization_id = $1 AND user_id = $2),
          upd AS (UPDATE organization_memberships m SET role = $3 FROM target
                  WHERE m.organization_id = $1 AND m.user_id = target.user_id AND target.role <> 'OWNER'
                  RETURNING m.user_id, m.role, m.joined_at)
     SELECT (SELECT role FROM target) AS current,
            (SELECT json_build_object('id', u.id, 'fullName', u.full_name, 'email', u.email, 'role', upd.role, 'joinedAt', upd.joined_at)
             FROM upd JOIN app_users u ON u.id = upd.user_id) AS member`,
    [c.get('org').id, userId, role],
  );
  if (!row!.current) notFound('Member');
  if (!row!.member) throw new ApiError(403, 'FORBIDDEN', OWNER_PROTECTED);
  return c.json(row!.member);
});

// Removing a member unassigns their tasks and workflow steps automatically: the assignee
// foreign keys use ON DELETE SET NULL (assigned_to) on the membership.
memberRoutes.delete('/:userId', allow('owner'), async (c) => {
  const [row] = await c.var.db.query<{ current: Role | null; removed: boolean }>(
    `WITH target AS (SELECT user_id, role FROM organization_memberships WHERE organization_id = $1 AND user_id = $2),
          del AS (DELETE FROM organization_memberships m USING target
                  WHERE m.organization_id = $1 AND m.user_id = target.user_id AND target.role <> 'OWNER' RETURNING m.user_id)
     SELECT (SELECT role FROM target) AS current, EXISTS (SELECT 1 FROM del) AS removed`,
    [c.get('org').id, pathId(c, 'userId', 'Member')],
  );
  if (!row!.current) notFound('Member');
  if (!row!.removed) throw new ApiError(403, 'FORBIDDEN', OWNER_PROTECTED);
  return c.body(null, 204);
});

// ---------------------------------------------------------------------------
// Invitations: /organizations/:orgId/invitations (OWNER only, as in v1)
// ---------------------------------------------------------------------------
export const invitationRoutes = new Hono<AppEnv>();

const invitationJson = (i: string) => `json_build_object(
  'id', ${i}.id, 'email', ${i}.email, 'role', ${i}.role, 'createdAt', ${i}.created_at, 'expiresAt', ${i}.expires_at,
  'status', CASE WHEN ${i}.accepted_at IS NOT NULL THEN 'ACCEPTED'
                 WHEN ${i}.expires_at <= now() AND (${i}.revoked_at IS NULL OR ${i}.revoked_at >= ${i}.expires_at) THEN 'EXPIRED'
                 WHEN ${i}.revoked_at IS NOT NULL THEN 'REVOKED'
                 ELSE 'PENDING' END)`;

invitationRoutes.get('/', allow('owner'), async (c) => {
  const [row] = await c.var.db.query<{ items: Invitation[] }>(
    `SELECT coalesce(json_agg(${invitationJson('i')} ORDER BY i.created_at DESC), '[]'::json) AS items
     FROM (SELECT * FROM member_invitations WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 100) i`,
    [c.get('org').id],
  );
  return c.json({ items: row!.items });
});

invitationRoutes.post('/', allow('owner'), async (c) => {
  const input = await parseBody(c, invitationSchema);
  const org = c.get('org');
  const token = randomToken();
  let results;
  try {
    results = await c.var.db.transaction([
      // An expired, never-used invitation for the same email is closed first.
      {
        text: `UPDATE member_invitations SET revoked_at = now()
               WHERE organization_id = $1 AND email = $2 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at <= now()`,
        params: [org.id, input.email],
      },
      {
        text: `WITH is_member AS (
                 SELECT 1 FROM organization_memberships m JOIN app_users u ON u.id = m.user_id
                 WHERE m.organization_id = $1 AND u.email = $2
               ), open_invite AS (
                 SELECT 1 FROM member_invitations
                 WHERE organization_id = $1 AND email = $2 AND accepted_at IS NULL AND revoked_at IS NULL
               ), ins AS (
                 INSERT INTO member_invitations (organization_id, email, role, token_hash, invited_by, expires_at)
                 SELECT $1, $2, $3, $4, $5, now() + interval '7 days'
                 WHERE NOT EXISTS (SELECT 1 FROM is_member) AND NOT EXISTS (SELECT 1 FROM open_invite)
                   AND (SELECT count(*) FROM member_invitations
                        WHERE organization_id = $1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()) < $6
                 RETURNING *)
               SELECT EXISTS (SELECT 1 FROM is_member) AS is_member,
                      EXISTS (SELECT 1 FROM open_invite) AS has_open,
                      (SELECT ${invitationJson('ins')} FROM ins) AS invitation`,
        params: [org.id, input.email, input.role, await sha256Hex(token), c.get('session')!.user.id, CAPS.openInvitationsPerWorkspace],
      },
    ]);
  } catch (err) {
    if (err instanceof DbError && err.code === PG.UNIQUE_VIOLATION) {
      throw new ApiError(409, 'CONFLICT', 'A pending invitation already exists for this email.');
    }
    throw err;
  }
  const row = results[1]![0] as { is_member: boolean; has_open: boolean; invitation: Invitation | null };
  if (row.is_member) throw new ApiError(409, 'CONFLICT', 'This person is already a member of the workspace.');
  if (row.has_open) throw new ApiError(409, 'CONFLICT', 'A pending invitation already exists for this email.');
  if (!row.invitation) limitReached(`A workspace can have at most ${CAPS.openInvitationsPerWorkspace} pending invitations.`);
  // The token travels in the URL fragment (#), which browsers never send to servers, so it
  // cannot end up in access logs or Referer headers. It is shown once and never stored.
  return c.json<CreatedInvitation>({ ...row.invitation, token, inviteUrl: `${c.env.APP_ORIGIN}/join#token=${token}` }, 201);
});

invitationRoutes.delete('/:invitationId', allow('owner'), async (c) => {
  const rows = await c.var.db.query(
    `UPDATE member_invitations SET revoked_at = now()
     WHERE organization_id = $1 AND id = $2 AND accepted_at IS NULL AND revoked_at IS NULL RETURNING id`,
    [c.get('org').id, pathId(c, 'invitationId', 'Invitation')],
  );
  if (rows.length === 0) notFound('Pending invitation');
  return c.body(null, 204);
});

// ---------------------------------------------------------------------------
// Accept: POST /api/v1/invitations/accept (any signed-in, non-demo user)
// ---------------------------------------------------------------------------
export const acceptRoutes = new Hono<AppEnv>();

interface AcceptRow {
  accepted_at: Date | null;
  revoked_at: Date | null;
  expired: boolean;
  email_matches: boolean;
  is_demo: boolean;
  already_member: boolean;
  joined: boolean;
  workspace: WorkspaceSummary;
}

acceptRoutes.post('/accept', requireSession, async (c) => {
  const user = c.get('session')!.user;
  if (user.isDemo) throw new ApiError(403, 'FORBIDDEN', 'Demo accounts cannot join other workspaces. Create a free account first.');
  const { token } = await parseBody(c, acceptInvitationSchema);
  let row: AcceptRow | undefined;
  try {
    [row] = await c.var.db.query<AcceptRow>(
      `WITH inv AS (
         SELECT i.id, i.organization_id, i.role, i.email, i.accepted_at, i.revoked_at, i.expires_at <= now() AS expired,
                o.name, o.industry, o.is_demo
         FROM member_invitations i JOIN organizations o ON o.id = i.organization_id
         WHERE i.token_hash = $1
       ), already AS (
         SELECT 1 FROM organization_memberships m JOIN inv ON m.organization_id = inv.organization_id WHERE m.user_id = $2
       ), joined AS (
         INSERT INTO organization_memberships (organization_id, user_id, role)
         SELECT organization_id, $2, role FROM inv
         WHERE accepted_at IS NULL AND revoked_at IS NULL AND NOT expired AND email = $3 AND NOT is_demo
           AND NOT EXISTS (SELECT 1 FROM already)
         RETURNING organization_id
       ), mark AS (
         UPDATE member_invitations SET accepted_at = now()
         WHERE id = (SELECT id FROM inv) AND EXISTS (SELECT 1 FROM joined)
       )
       SELECT inv.accepted_at, inv.revoked_at, inv.expired, inv.email = $3 AS email_matches, inv.is_demo,
              EXISTS (SELECT 1 FROM already) AS already_member, EXISTS (SELECT 1 FROM joined) AS joined,
              json_build_object('id', inv.organization_id, 'name', inv.name, 'industry', inv.industry,
                                'role', inv.role, 'isDemo', inv.is_demo) AS workspace
       FROM inv`,
      [await sha256Hex(token), user.id, user.email],
    );
  } catch (err) {
    if (err instanceof DbError && err.code === PG.UNIQUE_VIOLATION) throw new ApiError(409, 'CONFLICT', 'You are already a member of this workspace.');
    throw err;
  }
  if (!row) notFound('Invitation');
  if (row.accepted_at || row.revoked_at) throw new ApiError(409, 'CONFLICT', 'This invitation can no longer be used.');
  if (row.expired) throw new ApiError(410, 'INVITATION_EXPIRED', 'This invitation has expired. Ask the workspace owner for a new link.');
  if (!row.email_matches) throw new ApiError(403, 'FORBIDDEN', 'This invitation was sent to a different email address.');
  if (row.is_demo) throw new ApiError(403, 'FORBIDDEN', 'Demo workspaces cannot be joined.');
  if (row.already_member) throw new ApiError(409, 'CONFLICT', 'You are already a member of this workspace.');
  return c.json<AcceptInvitationResponse>({ workspace: row.workspace });
});
