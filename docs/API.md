# API

Status: **Phase 3** endpoints. Business endpoints are added in Phase 4.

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

## Scheduled

Cron `17 */6 * * *` runs `SELECT * FROM cleanup_expired()` (one statement).
