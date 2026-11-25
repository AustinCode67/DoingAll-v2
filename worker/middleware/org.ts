import { createMiddleware } from 'hono/factory';
import type { Role } from '../../shared/api';
import { can, type Level } from '../../shared/permissions';
import { ApiError } from '../lib/errors';
import { isUuid } from '../lib/query';
import type { AppEnv } from '../types';

/**
 * Every /organizations/:orgId/* request: the signed-in user must be a member.
 * Non-members (and malformed ids) get 404, so the API never reveals that a workspace exists.
 * Every query in the routes below additionally filters by organization_id.
 */
export const requireMembership = createMiddleware<AppEnv>(async (c, next) => {
  const session = c.get('session');
  if (!session) throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in to continue.');
  const orgId = c.req.param('orgId');
  if (!orgId || !isUuid(orgId)) throw new ApiError(404, 'NOT_FOUND', 'Workspace not found.');
  const [row] = await c.var.db.query<{ role: Role }>(
    'SELECT role FROM organization_memberships WHERE organization_id = $1 AND user_id = $2',
    [orgId, session.user.id],
  );
  if (!row) throw new ApiError(404, 'NOT_FOUND', 'Workspace not found.');
  c.set('org', { id: orgId, role: row.role });
  await next();
});

/** Route guard: the member's role must reach `level` (shared/permissions.ts). */
export function allow(level: Exclude<Level, 'signed-in'>) {
  return createMiddleware<AppEnv>(async (c, next) => {
    if (!can(c.get('org').role, level)) {
      throw new ApiError(403, 'FORBIDDEN', level === 'owner' ? 'Only the workspace owner can do this.' : 'Only owners and admins can do this.');
    }
    await next();
  });
}
