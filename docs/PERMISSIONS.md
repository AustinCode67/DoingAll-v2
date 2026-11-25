# Permissions

Generated from `shared/permissions.ts` by `npm.cmd run docs:permissions`. Do not edit by hand:
a test fails if this file and the code disagree.

## Model (replicated from v1)

- **read**: any member of the workspace (OWNER, ADMIN, MEMBER).
- **write**: OWNER or ADMIN. MEMBER is blocked (`403`).
- **owner**: OWNER only.
- **signed-in**: any signed-in user. Not workspace-scoped.
- Not signed in: `401` on every route below.
- Not a member of the workspace (or a malformed id): `404`, so the API never reveals that a workspace exists.
- Every query in a workspace route also filters by `organization_id`, so ids from another workspace are `404` too (tested).

## Matrix (paths below `/api/v1`)

| Route | Level | OWNER | ADMIN | MEMBER | Non-member | Notes |
|---|---|---|---|---|---|---|
| `GET /organizations` | signed-in | yes | yes | yes | yes | Lists only your own workspaces. |
| `POST /organizations` | signed-in | yes | yes | yes | yes | You become OWNER. Max 20 workspaces per user. |
| `GET /organizations/:orgId` | read | yes | yes | yes | **404** |  |
| `PUT /organizations/:orgId` | write | yes | yes | **403** | **404** | Settings: name, industry, description. |
| `GET /organizations/:orgId/dashboard` | read | yes | yes | yes | **404** |  |
| `GET /organizations/:orgId/reports` | read | yes | yes | yes | **404** |  |
| `GET /organizations/:orgId/customers` | read | yes | yes | yes | **404** |  |
| `GET /organizations/:orgId/customers/:customerId` | read | yes | yes | yes | **404** |  |
| `POST /organizations/:orgId/customers` | write | yes | yes | **403** | **404** |  |
| `PUT /organizations/:orgId/customers/:customerId` | write | yes | yes | **403** | **404** |  |
| `DELETE /organizations/:orgId/customers/:customerId` | write | yes | yes | **403** | **404** |  |
| `GET /organizations/:orgId/tasks` | read | yes | yes | yes | **404** |  |
| `GET /organizations/:orgId/tasks/:taskId` | read | yes | yes | yes | **404** |  |
| `POST /organizations/:orgId/tasks` | write | yes | yes | **403** | **404** |  |
| `PUT /organizations/:orgId/tasks/:taskId` | write | yes | yes | **403** | **404** |  |
| `DELETE /organizations/:orgId/tasks/:taskId` | write | yes | yes | **403** | **404** |  |
| `PATCH /organizations/:orgId/tasks/:taskId/status` | read | yes | yes | yes | **404** | OWNER/ADMIN: any task. MEMBER: only tasks assigned to them (v1 rule). |
| `GET /organizations/:orgId/workflows` | read | yes | yes | yes | **404** |  |
| `GET /organizations/:orgId/workflows/:workflowId` | read | yes | yes | yes | **404** |  |
| `POST /organizations/:orgId/workflows` | write | yes | yes | **403** | **404** |  |
| `PUT /organizations/:orgId/workflows/:workflowId` | write | yes | yes | **403** | **404** | DRAFT only. |
| `DELETE /organizations/:orgId/workflows/:workflowId` | write | yes | yes | **403** | **404** | DRAFT only. |
| `POST /organizations/:orgId/workflows/:workflowId/activate` | write | yes | yes | **403** | **404** |  |
| `POST /organizations/:orgId/workflows/:workflowId/launch` | write | yes | yes | **403** | **404** | ACTIVE only. Needs an Idempotency-Key header. |
| `GET /organizations/:orgId/workflow-runs` | read | yes | yes | yes | **404** |  |
| `GET /organizations/:orgId/workflow-runs/:runId` | read | yes | yes | yes | **404** |  |
| `GET /organizations/:orgId/members` | read | yes | yes | yes | **404** |  |
| `PATCH /organizations/:orgId/members/:userId/role` | owner | yes | **403** | **403** | **404** | The OWNER (yourself) cannot be changed. |
| `DELETE /organizations/:orgId/members/:userId` | owner | yes | **403** | **403** | **404** | The OWNER cannot be removed. Their tasks are unassigned. |
| `GET /organizations/:orgId/invitations` | owner | yes | **403** | **403** | **404** |  |
| `POST /organizations/:orgId/invitations` | owner | yes | **403** | **403** | **404** | Returns the link once; only its SHA-256 is stored. |
| `DELETE /organizations/:orgId/invitations/:invitationId` | owner | yes | **403** | **403** | **404** | Revokes a pending invitation. |
| `POST /organizations/:orgId/ai/suggest-workflow` | write | yes | yes | **403** | **404** | AI limit: 6/min per user + daily caps. Returns a draft; never saves. |
| `POST /organizations/:orgId/ai/refine-workflow` | write | yes | yes | **403** | **404** | Returns an edited draft; never saves. |
| `POST /organizations/:orgId/ai/analyze-workflow` | write | yes | yes | **403** | **404** | Read-only review of a draft. |
| `POST /organizations/:orgId/ai/business-recommendations` | write | yes | yes | **403** | **404** | Read-only suggestions from the 13 metrics. |
| `GET /ai/usage` | signed-in | yes | yes | yes | yes | Your remaining AI calls today. |
| `POST /invitations/accept` | signed-in | yes | yes | yes | yes | Your account email must match the invitation. Demo accounts cannot join. |

## Rules beyond the level

- **Task status** (`PATCH .../tasks/:taskId/status`): a MEMBER may only change tasks assigned to them (v1 rule). Other tasks: `403`.
- **Owner protection**: the OWNER's role cannot be changed and the OWNER cannot be removed (`403`). There is exactly one OWNER per workspace (database index).
- **Removing a member** unassigns their tasks and workflow steps (database foreign key `ON DELETE SET NULL`).
- **Invitations** are accepted only by the account whose email matches (consent). Demo accounts cannot accept, and demo workspaces cannot be joined.
- **Assignees** must be members of the same workspace (database foreign key; the API answers `400` on the field).

## New in v2 (v1 had no such route)

- `PUT /organizations/:orgId` (settings): **write**, decided by Austin on 2026-11-25.
- `GET .../dashboard` and `GET .../reports`: **read**. v1 only computed these metrics inside its AI route.
- AI routes (Phase 5) will be **write**, as in v1.
