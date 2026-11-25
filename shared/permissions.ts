// Permission model, replicated from v1 (cloudflare-backend/src/security/access.ts and routes).
// Shared by the API (enforcement), the tests (every cell is checked) and the UI (what to show).
// Explicit .ts extension: this file is also loaded directly by Node (scripts/gen-permissions-doc.ts).
import type { Role } from './api.ts';

/**
 * read  = any member (OWNER, ADMIN, MEMBER)
 * write = OWNER or ADMIN (MEMBER is blocked)
 * owner = OWNER only
 * signed-in = any signed-in user, not workspace-scoped
 */
export type Level = 'read' | 'write' | 'owner' | 'signed-in';

const RANK: Record<Role, number> = { MEMBER: 1, ADMIN: 2, OWNER: 3 };
const NEEDED: Record<Exclude<Level, 'signed-in'>, number> = { read: 1, write: 2, owner: 3 };

export function can(role: Role, level: Exclude<Level, 'signed-in'>): boolean {
  return RANK[role] >= NEEDED[level];
}

export interface RoutePermission {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Path below /api/v1. */
  path: string;
  level: Level;
  /** Extra rule beyond the level, if any. */
  note?: string;
}

/** Every business route and the level it requires. docs/PERMISSIONS.md is generated from the same list. */
export const ROUTE_PERMISSIONS: readonly RoutePermission[] = [
  { method: 'GET', path: '/organizations', level: 'signed-in', note: 'Lists only your own workspaces.' },
  { method: 'POST', path: '/organizations', level: 'signed-in', note: 'You become OWNER. Max 20 workspaces per user.' },
  { method: 'GET', path: '/organizations/:orgId', level: 'read' },
  { method: 'PUT', path: '/organizations/:orgId', level: 'write', note: 'Settings: name, industry, description.' },
  { method: 'GET', path: '/organizations/:orgId/dashboard', level: 'read' },
  { method: 'GET', path: '/organizations/:orgId/reports', level: 'read' },

  { method: 'GET', path: '/organizations/:orgId/customers', level: 'read' },
  { method: 'GET', path: '/organizations/:orgId/customers/:customerId', level: 'read' },
  { method: 'POST', path: '/organizations/:orgId/customers', level: 'write' },
  { method: 'PUT', path: '/organizations/:orgId/customers/:customerId', level: 'write' },
  { method: 'DELETE', path: '/organizations/:orgId/customers/:customerId', level: 'write' },

  { method: 'GET', path: '/organizations/:orgId/tasks', level: 'read' },
  { method: 'GET', path: '/organizations/:orgId/tasks/:taskId', level: 'read' },
  { method: 'POST', path: '/organizations/:orgId/tasks', level: 'write' },
  { method: 'PUT', path: '/organizations/:orgId/tasks/:taskId', level: 'write' },
  { method: 'DELETE', path: '/organizations/:orgId/tasks/:taskId', level: 'write' },
  {
    method: 'PATCH',
    path: '/organizations/:orgId/tasks/:taskId/status',
    level: 'read',
    note: 'OWNER/ADMIN: any task. MEMBER: only tasks assigned to them (v1 rule).',
  },

  { method: 'GET', path: '/organizations/:orgId/workflows', level: 'read' },
  { method: 'GET', path: '/organizations/:orgId/workflows/:workflowId', level: 'read' },
  { method: 'POST', path: '/organizations/:orgId/workflows', level: 'write' },
  { method: 'PUT', path: '/organizations/:orgId/workflows/:workflowId', level: 'write', note: 'DRAFT only.' },
  { method: 'DELETE', path: '/organizations/:orgId/workflows/:workflowId', level: 'write', note: 'DRAFT only.' },
  { method: 'POST', path: '/organizations/:orgId/workflows/:workflowId/activate', level: 'write' },
  { method: 'POST', path: '/organizations/:orgId/workflows/:workflowId/launch', level: 'write', note: 'ACTIVE only. Needs an Idempotency-Key header.' },

  { method: 'GET', path: '/organizations/:orgId/workflow-runs', level: 'read' },
  { method: 'GET', path: '/organizations/:orgId/workflow-runs/:runId', level: 'read' },

  { method: 'GET', path: '/organizations/:orgId/members', level: 'read' },
  { method: 'PATCH', path: '/organizations/:orgId/members/:userId/role', level: 'owner', note: 'The OWNER (yourself) cannot be changed.' },
  { method: 'DELETE', path: '/organizations/:orgId/members/:userId', level: 'owner', note: 'The OWNER cannot be removed. Their tasks are unassigned.' },
  { method: 'GET', path: '/organizations/:orgId/invitations', level: 'owner' },
  { method: 'POST', path: '/organizations/:orgId/invitations', level: 'owner', note: 'Returns the link once; only its SHA-256 is stored.' },
  { method: 'DELETE', path: '/organizations/:orgId/invitations/:invitationId', level: 'owner', note: 'Revokes a pending invitation.' },
  { method: 'POST', path: '/organizations/:orgId/ai/suggest-workflow', level: 'write', note: 'AI limit: 6/min per user + daily caps. Returns a draft; never saves.' },
  { method: 'POST', path: '/organizations/:orgId/ai/refine-workflow', level: 'write', note: 'Returns an edited draft; never saves.' },
  { method: 'POST', path: '/organizations/:orgId/ai/analyze-workflow', level: 'write', note: 'Read-only review of a draft.' },
  { method: 'POST', path: '/organizations/:orgId/ai/business-recommendations', level: 'write', note: 'Read-only suggestions from the 13 metrics.' },
  { method: 'GET', path: '/ai/usage', level: 'signed-in', note: 'Your remaining AI calls today.' },
  {
    method: 'POST',
    path: '/invitations/accept',
    level: 'signed-in',
    note: 'Your account email must match the invitation. Demo accounts cannot join.',
  },
] as const;
