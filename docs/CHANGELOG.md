# Changelog

## Phase 5: AI (2026-11-25/26)
- Four v1 AI contracts ported (verbatim system prompts, strict `zod/mini` schemas), model adapters, one retry on malformed output only, 90 s hard timeout.
- Model chosen by measurement: **granite-4.0-h-micro** (40/40 schema-valid, ~5.9 neurons/call). gemma measured at 91–126 neurons/call with failures.
- Prompt tuning with automatic checks and a stop rule: refine 3/21 → **rule-based**; analyze 10/21 → **hybrid** (rule checks find issues, granite words them).
- Recommendations post-validation removes invented deadlines and filler about healthy metrics.
- Daily **neuron** budgets (global 5,000 / user 300 / demo 150) with worst-case reservation in `ai_usage` (`0004_ai_neurons.sql`).
- `source: "ai" | "rules"` on every AI answer; `shared/ai-labels.ts` holds the UI wording.
- `npm.cmd run dev:ai` (remote Workers AI) vs `npm.cmd run dev` (offline); opt-in real-call evaluations that save after every call.

## Phase 4: business API (2026-11-25)
- Workspaces (create, list, settings), dashboard KPIs, reports (13 v1 metric keys).
- Customers and tasks with server-side search, filters (status, priority, assignee, overdue), sorting and pagination.
- Workflows: builder (1–20 steps), DRAFT edit/delete, activate, and **launch as one atomic CTE** with a required `Idempotency-Key` (replays return the same result; races resolved by the primary key).
- Workflow runs with progress computed from linked task statuses.
- Team: roles, removal (auto-unassign), invitations by copyable link (token in URL fragment, SHA-256 stored, email must match).
- Permission matrix in `shared/permissions.ts`; `docs/PERMISSIONS.md` generated from it; every route × every role tested.
- Free-tier storage caps per user and workspace.

## Phase 3: authentication and security (2026-11-25)
- Register, login (one CTE, exactly one `crypt()`, no user enumeration), logout, me.
- Sessions: SHA-256-hashed opaque tokens, `__Host-` cookie, 7-day sliding / 30-day absolute expiry, refreshed at most hourly in the same statement that loads the session.
- CSRF protection by exact Origin + JSON-only bodies + SameSite=Lax (replaces v1's token endpoint).
- Workers Rate Limiting bindings (auth, demo, API) with 429 + Retry-After; 64 KB body limit; friendly 503 on database outages.
- `0003_auth_demo.sql`: `start_demo()` (cap checked under a lock), `reset_demo()`, `user_workspaces_json()`.
- `/api/warm`, `/api/ready`; cron handler calls `cleanup_expired()`.
- Switched shared schemas to `zod/mini` (Worker bundle 114 KB to 87 KB gzip).

## Phase 2: database (2026-11-25)
- `0001_init.sql`: v1 V1–V6 schema ported, plus sessions, ai_usage, idempotency_keys. The database itself enforces assignee membership, workspace-consistent workflow references, demo isolation, one OWNER per workspace and task completion tracking.
- `0002_demo.sql`: `create_demo_workspace()` (fictional seed, built inside Postgres) and `cleanup_expired()` (one-statement cron cleanup in a safe order).
- `db:migrate` / `db:check` scripts. A `Db` interface with Neon HTTP and PGlite implementations.
- Neon project `doingall-v2` (AWS Singapore, **Postgres 18.7**) with a `dev` branch, migrated and checked.
- Decision: Postgres 18 instead of the brief's 17 (the Neon project was created on 18; tests use PGlite 0.5.17 = 18.7).

## Phase 1: scaffold and tooling (2026-11-25)
- Vite 8 + React 19 + TypeScript 7 app with `@cloudflare/vite-plugin`; Hono Worker exposing only `GET /api/health`.
- Standard JSON error format, JSON 404 for unknown `/api/*`, API security headers, request IDs.
- `public/_headers` with strict CSP, HSTS, frame/permissions policies and immutable `/assets/*` caching.
- Split tsconfigs (app / worker / node), oxlint, Vitest, Playwright, GitHub Actions CI (no secrets, no deploy).
- `wrangler.jsonc` with AI binding, 4 rate limiters, cron trigger, sampled observability; `AI_MODEL` placeholder `template-only`.

## Phase 0: setup (2026-11-24)
- Repository, build brief, standing rules and verified free-tier limits.
