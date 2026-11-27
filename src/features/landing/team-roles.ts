/**
 * What each role can do, as shown on the landing page. This is a short summary of
 * docs/PERMISSIONS.md (generated from shared/permissions.ts, the matrix the API enforces).
 * It is typed out here so the landing page does not bundle the whole matrix.
 * tests/app/landing-roles.test.ts checks every cell against the real matrix, so the two cannot drift.
 */
export type RoleCell = 'Yes' | 'No' | 'Assigned only';

export interface RoleRow {
  label: string;
  /** A route in shared/permissions.ts that decides this row. */
  route: string;
  owner: RoleCell;
  admin: RoleCell;
  member: RoleCell;
}

export const ROLE_ROWS: readonly RoleRow[] = [
  { label: 'See customers, tasks, workflows and reports', route: 'GET /organizations/:orgId/tasks', owner: 'Yes', admin: 'Yes', member: 'Yes' },
  { label: 'Change a task’s status', route: 'PATCH /organizations/:orgId/tasks/:taskId/status', owner: 'Yes', admin: 'Yes', member: 'Assigned only' },
  { label: 'Create, edit and delete customers, tasks and workflows', route: 'POST /organizations/:orgId/tasks', owner: 'Yes', admin: 'Yes', member: 'No' },
  { label: 'Launch workflows and use AI Studio', route: 'POST /organizations/:orgId/workflows/:workflowId/launch', owner: 'Yes', admin: 'Yes', member: 'No' },
  { label: 'Edit workspace settings', route: 'PUT /organizations/:orgId', owner: 'Yes', admin: 'Yes', member: 'No' },
  { label: 'Change roles, remove members and invite people', route: 'POST /organizations/:orgId/invitations', owner: 'Yes', admin: 'No', member: 'No' },
];
