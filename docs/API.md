# API

Status: **Phases 3–4** (auth, demo, business). AI endpoints are added in Phase 5. Who may call what: [PERMISSIONS.md](PERMISSIONS.md).

- Base: same origin as the app (`/api/...`). All responses are JSON, except `204`.
- Errors: `{ "error": { "code": "VALIDATION_FAILED", "message": "...", "details"?: [{ "path", "message" }], "requestId": "..." } }`. Codes are listed in `shared/api.ts`.
- Writes (`POST/PUT/PATCH/DELETE`) need `Origin: <APP_ORIGIN>` and, if they have a body, `Content-Type: application/json`. Otherwise `403` (see docs/SECURITY.md).
- Auth: the `__Host-da_session` cookie (`da_session` in development), set by register, login and demo start.
- Rate limits answer `429` with `Retry-After: 60`.

## System

| Method & path | Auth | Description | Responses |
|---|---|---|---|
| `GET /api/health` | none | Liveness, no database | `200 {status:"ok", version}` |
| `GET /api/warm` | none, API limit per IP | Wakes Neon with `SELECT 1` | `204`, `503` |
| `GET /api/ready` | none, API limit per IP | Database reachable | `200 {status:"ready"}`, `503` |

## Auth (`/api/v1/auth`)

| Method & path | Auth | Body | Success | Errors |
|---|---|---|---|---|
| `POST /register` | none (auth limit) | `{fullName, email, password}` | `201 SessionResponse` + cookie | `400`, `409 EMAIL_TAKEN`, `429` |
| `POST /login` | none (auth limit) | `{email, password}` | `200 SessionResponse` + cookie | `400`, `401 INVALID_CREDENTIALS`, `429` |
| `POST /logout` | optional | none | `204`, cookie cleared | none |
| `GET /me` | session | none | `200 SessionResponse` | `401` |

`SessionResponse = { user: { id, fullName, email, isDemo, demoExpiresAt }, workspaces: [{ id, name, industry, role, isDemo }] }`. Login returns the workspaces directly, so the app needs no extra `/me` call.

Rules: `email` is trimmed and lower-cased. `password` must be at least 10 characters and at most 72 UTF-8 bytes. `fullName` must be 1–120 characters.

## Demo (`/api/v1/demo`)

| Method & path | Auth | Success | Errors |
|---|---|---|---|
| `POST /start` | none (demo limit: 3/min/IP) | `201 SessionResponse` + 24 h cookie | `429`, `503 DEMO_CAPACITY_REACHED` |
| `POST /reset` | demo session | `200 {workspaceId}` (fresh workspace, same expiry) | `401`, `403` (not a demo user) |

## Business API (`/api/v1/organizations/...`)

Conventions:
- Workspace routes are `/organizations/:orgId/...`. Non-members and malformed ids get `404`. Too low a role gets `403`.
- Lists are paginated: `?page=1&pageSize=25` (max `100`) → `{ items, page, pageSize, total }`. Bad parameters get `400` with `details`.
- Calendar dates are `"YYYY-MM-DD"` ("today" = Malaysia time). Timestamps are ISO strings. Blank optional text is stored as `null`.
- Storage caps (free tier): 20 workspaces per user, 1,000 customers, 2,000 tasks, 100 workflows, 50 pending invitations per workspace. Over a cap: `409 LIMIT_REACHED`.

### Workspaces
| Route | Body / query | Success |
|---|---|---|
| `GET /organizations` | none | `200 {items: WorkspaceSummary[]}` |
| `POST /organizations` | `{name, industry, description?}` | `201 WorkspaceSummary` (you are OWNER) |
| `GET /organizations/:orgId` | none | `200 Workspace` (role, memberCount, demo expiry) |
| `PUT /organizations/:orgId` | `{name, industry, description?}` | `200 Workspace` |
| `GET .../dashboard` | none | `200 {kpis:{openTasks, overdueTasks, doneLast7Days, leads, activeCustomers, runningWorkflows}, tasksByStatus, recentActivity[8]}` |
| `GET .../reports` | none | `200 {metrics: 13 keys (shared/api.ts METRIC_KEYS), generatedAt}` |

`industry` is one of `RETAIL, IT_TECHNOLOGY, PROFESSIONAL_SERVICES, MARKETING, MANUFACTURING, LOGISTICS, HEALTHCARE, FOOD_BEVERAGE, EDUCATION, OTHER`.

### Customers: `.../customers`
| Route | Body / query | Success |
|---|---|---|
| `GET /` | `?q=&status=LEAD\|ACTIVE\|INACTIVE&page&pageSize` (q searches name, email, phone) | `200 {items, page, pageSize, total, statusCounts}` |
| `GET /:customerId` | none | `200 Customer` |
| `POST /` | `{name, status, email?, phone?, notes?}` | `201 Customer` |
| `PUT /:customerId` | same as POST | `200 Customer` |
| `DELETE /:customerId` | none | `204` |

### Tasks: `.../tasks`
| Route | Body / query | Success |
|---|---|---|
| `GET /` | `?status&priority&assignee=me\|unassigned\|<userId>&overdue=true&q&sort=created\|due&page&pageSize` | `200 {items, …, statusCounts}` |
| `GET /:taskId` | none | `200 Task` (with `assignee`, `isOverdue`, `completedAt`) |
| `POST /` | `{title, status, priority, description?, dueDate?, assignedTo?}` | `201 Task` (assignee must be a member, else `400` on `assignedTo`) |
| `PUT /:taskId` | same as POST | `200 Task` |
| `PATCH /:taskId/status` | `{status}` | `200 Task` (MEMBER: only own tasks) |
| `DELETE /:taskId` | none | `204` |

### Workflows: `.../workflows`
| Route | Body / headers | Success |
|---|---|---|
| `GET /` | `?page&pageSize` | `200 {items: WorkflowSummary[], …}` |
| `GET /:workflowId` | none | `200 Workflow` (ordered `steps`) |
| `POST /` | `{name, description?, steps: 1–20 × {title, priority, description?, dueInDays? 0–365, assignedTo?}}` | `201 Workflow` (DRAFT) |
| `PUT /:workflowId` | same as POST | `200 Workflow`. DRAFT only, else `409` (nothing changes) |
| `DELETE /:workflowId` | none | `204`. DRAFT only, else `409` |
| `POST /:workflowId/activate` | none | `200 Workflow` (ACTIVE; idempotent) |
| `POST /:workflowId/launch` | header `Idempotency-Key` (16–128 of `A-Z a-z 0-9 - _`) | `201 {runId, workflowId, tasksCreated, startedAt}`. A repeat of the same key returns the same body with `Idempotent-Replayed: true`. Not ACTIVE: `409`. |

Launch is **one SQL statement**: it creates the run, one TODO task per step (due = today + `dueInDays`, same assignee) and the step links, and stores the response under the key. Either all of it happens or none of it does (tested by forcing a failure).

### Workflow runs: `.../workflow-runs`
| Route | Query | Success |
|---|---|---|
| `GET /` | `?workflowId&page&pageSize` | `200 {items: RunSummary[], …}` newest first |
| `GET /:runId` | none | `200 {run, tasks: [{stepOrder, stepTitle, task \| null}]}` |

Progress is computed from the linked tasks' current status: `NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`, or `NEEDS_ATTENTION` (a linked task was deleted).

### Team: `.../members`, `.../invitations`, `/invitations/accept`
| Route | Body | Success |
|---|---|---|
| `GET .../members` | none | `200 {items: Member[]}` (owner first) |
| `PATCH .../members/:userId/role` | `{role: ADMIN\|MEMBER}` | `200 Member`. OWNER: `403` |
| `DELETE .../members/:userId` | none | `204` (their tasks are unassigned). OWNER: `403` |
| `GET .../invitations` | none | `200 {items: Invitation[]}` (status PENDING/ACCEPTED/REVOKED/EXPIRED, never the token) |
| `POST .../invitations` | `{email, role}` | `201 {…, token, inviteUrl}`, shown **once**. Only the SHA-256 is stored. Member or pending invite already exists: `409` |
| `DELETE .../invitations/:invitationId` | none | `204` (revoked) |
| `POST /invitations/accept` | `{token}` | `200 {workspace}`. Wrong email: `403`. Used or revoked: `409`. Expired: `410`. Unknown: `404`. Demo accounts and demo workspaces: `403` |

`inviteUrl` is `<APP_ORIGIN>/join#token=…`. The token is in the URL **fragment**, which browsers never send to servers, so it stays out of access logs and `Referer` headers.

## AI (`.../organizations/:orgId/ai/...`, OWNER/ADMIN, 6/min per user)

Every answer: `{ source: "ai" | "rules", notice, result, neuronsRemainingToday }`. `source` says honestly who produced `result`. The UI shows it as **"AI-generated"** or **"Rule-based"** (`shared/ai-labels.ts`). Nothing here saves data: results are drafts the user reviews and saves through the normal API.

| Route | Body | Produced by | Result |
|---|---|---|---|
| `POST /suggest-workflow` | `{goal}` (5–600 chars) | granite; rules if AI is off, over budget or fails | `{name, description, steps[3–8]}` |
| `POST /refine-workflow` | `{instruction, workflow}` | **rules only** (granite failed the automatic checks: 3/21) | `{name, description, steps[1–20]}`; `notice` lists what changed |
| `POST /analyze-workflow` | `{workflow}` | **hybrid**: rule checks find the issues (due-day ordering, later step due on day 0, near-duplicates, missing dates, priority mix, vague steps, no review, crowded days); granite only writes the summary and wording. Rules-only if AI is off or fails | `{summary, readiness, issues[≤8]}` |
| `POST /business-recommendations` | none (uses the 13 metrics) | granite + code clean-up (invented deadlines and filler about healthy metrics removed); rules if AI is off or fails | `{summary, recommendations[≤5] + evidenceValue}` |
| `GET /api/v1/ai/usage` | none | none | `{neuronsUsedToday, neuronBudget, neuronsRemainingToday, callsToday, resetsAt, aiAvailable}` |

Budgets: 300 neurons/day per user, 150 per demo user, 5,000 global (UTC day, worst case reserved before each call). See [FREE-TIER.md](FREE-TIER.md).

## Scheduled

Cron `17 */6 * * *` runs `SELECT * FROM cleanup_expired()` (one statement).
