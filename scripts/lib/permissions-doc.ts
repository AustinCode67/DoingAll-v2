// Renders docs/PERMISSIONS.md from shared/permissions.ts, the same matrix the API enforces and
// the tests check. A test fails if the committed doc is out of date.
import { can, ROUTE_PERMISSIONS, type Level } from '../../shared/permissions.ts';

const ROLES = ['OWNER', 'ADMIN', 'MEMBER'] as const;

function cell(level: Level, role: (typeof ROLES)[number]): string {
  if (level === 'signed-in') return 'yes';
  return can(role, level) ? 'yes' : '**403**';
}

export function renderPermissionsDoc(): string {
  const rows = ROUTE_PERMISSIONS.map(
    (r) =>
      `| \`${r.method} ${r.path}\` | ${r.level} | ${ROLES.map((role) => cell(r.level, role)).join(' | ')} | ${
        r.level === 'signed-in' ? 'yes' : '**404**'
      } | ${r.note ?? ''} |`,
  );
  return `# Permissions

Generated from \`shared/permissions.ts\` by \`npm.cmd run docs:permissions\`. Do not edit by hand:
a test fails if this file and the code disagree.

## Model (replicated from v1)

- **read**: any member of the workspace (OWNER, ADMIN, MEMBER).
- **write**: OWNER or ADMIN. MEMBER is blocked (\`403\`).
- **owner**: OWNER only.
- **signed-in**: any signed-in user. Not workspace-scoped.
- Not signed in: \`401\` on every route below.
- Not a member of the workspace (or a malformed id): \`404\`, so the API never reveals that a workspace exists.
- Every query in a workspace route also filters by \`organization_id\`, so ids from another workspace are \`404\` too (tested).

## Matrix (paths below \`/api/v1\`)

| Route | Level | OWNER | ADMIN | MEMBER | Non-member | Notes |
|---|---|---|---|---|---|---|
${rows.join('\n')}

## Rules beyond the level

- **Task status** (\`PATCH .../tasks/:taskId/status\`): a MEMBER may only change tasks assigned to them (v1 rule). Other tasks: \`403\`.
- **Owner protection**: the OWNER's role cannot be changed and the OWNER cannot be removed (\`403\`). There is exactly one OWNER per workspace (database index).
- **Removing a member** unassigns their tasks and workflow steps (database foreign key \`ON DELETE SET NULL\`).
- **Invitations** are accepted only by the account whose email matches (consent). Demo accounts cannot accept, and demo workspaces cannot be joined.
- **Assignees** must be members of the same workspace (database foreign key; the API answers \`400\` on the field).

## New in v2 (v1 had no such route)

- \`PUT /organizations/:orgId\` (settings): **write**, decided by Austin on 2026-11-25.
- \`GET .../dashboard\` and \`GET .../reports\`: **read**. v1 only computed these metrics inside its AI route.
- AI routes (Phase 5) will be **write**, as in v1.
`;
}
