# Changelog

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
