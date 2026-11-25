# Security

Status: **Phase 3**: authentication, sessions, CSRF and abuse protection. Phase 8 adds the full review (CSP, XSS, IDOR, dependency audit).

## Passwords: bcrypt inside Postgres

- Workers Free allows **10 ms of CPU per request**. bcrypt (cost 10) in JavaScript needs ~110–156 ms (measured in v1), so it cannot run in the Worker.
- Hashing and checking run in Postgres with `pgcrypto`: `crypt($password, gen_salt('bf', 10))` on register, and `crypt($password, stored_hash) = stored_hash` on login. The Worker only waits for the result.
- The database accepts only `$2a$` bcrypt hashes (CHECK constraint `app_users_password_hash_bcrypt`).
- **Policy:** at least 10 characters and **at most 72 UTF-8 bytes**. bcrypt silently ignores everything after byte 72, so longer passwords are *rejected* (at register *and* login), never truncated. NUL characters and broken Unicode are rejected too.
- Validation errors list the field and the rule only. The submitted value is never echoed (tested).
- **Logging:** a password reaches Postgres as a query *parameter*. `npm.cmd run db:check` verifies that Postgres does not log parameter values (`log_statement=none`, `log_parameter_max_length_on_error=0`; Neon `dev` passes). Neon's own HTTP proxy logging cannot be inspected from SQL.

## Login without user enumeration

`LOGIN_SQL` (worker/auth/sql.ts) is **one statement** that:
1. looks up the account by normalized email;
2. runs `crypt()` **exactly once**: against the real hash, or against a fixed dummy hash (of a random, discarded password) when the email is unknown;
3. creates the session only if the hash matches.

The `crypt()` attempt is a `MATERIALIZED` CTE on the outer side of a `LEFT JOIN`, so Postgres always evaluates it. A test counts `crypt()` calls with `pg_stat_xact_user_functions`: **1 for an existing email, 1 for an unknown email**. Wrong password and unknown email return byte-identical errors (`401 INVALID_CREDENTIALS`, "Email or password is incorrect."). Registration does reveal that an email is taken (`409`), as v1 did. It is rate-limited.

## Sessions

- Token: 32 random bytes from `crypto.getRandomValues`, base64url (43 chars). The database stores only its **SHA-256**, so a database leak does not expose usable cookies.
- Cookie: **`__Host-da_session`** in production with `Secure; HttpOnly; SameSite=Lax; Path=/` and no `Domain`. The `__Host-` prefix stops any other `*.workers.dev` site from setting or overwriting it. In development it is `da_session` (plain http://localhost cannot use `Secure`).
- Expiry: **7 days idle (sliding)**, **30 days absolute**. Demo sessions end with the demo (24 h). The idle expiry is extended **at most once per hour**, in the same single statement that loads the session, so ordinary requests do not write to the database.
- Expired or unknown cookies get `401` and are cleared. Malformed cookies are rejected before any database access.
- Logout deletes the session row and clears the cookie. Signing in, or starting a demo, deletes the browser's previous session.

## CSRF: Origin check + JSON + SameSite (replaces v1's CSRF-token endpoint)

v1 issued a CSRF token from `GET /api/v1/auth/csrf`, stored per session, and required it in a header. v2 drops the token because, for this same-origin JSON API, three cheaper rules give the same protection:

1. **Exact `Origin` on every state-changing request.** Every `POST/PUT/PATCH/DELETE` must carry `Origin` equal to `APP_ORIGIN`, otherwise `403 ORIGIN_REJECTED`. Browsers always attach `Origin` to cross-site and to same-origin non-GET requests, and page scripts cannot change it. A forged request from `evil.example` therefore always shows the wrong origin. Missing `Origin` is rejected too.
2. **JSON only.** Any request body must be `application/json`, otherwise `403 CONTENT_TYPE_REJECTED`. HTML forms (the classic CSRF vector) can only send form or text bodies. A cross-site `fetch` with JSON needs a CORS preflight, and this API never answers preflights with CORS headers.
3. **`SameSite=Lax` cookie.** Browsers do not attach the session cookie to cross-site sub-requests (fetch, XHR, form POST), only to top-level GET navigations, and GET never changes state here.

Benefits over v1: no extra round trip to fetch a token before the first write, no token storage or rotation, and nothing for the UI to cache or invalidate. Tests: missing/foreign/`null` Origin → 403; form/text/multipart bodies → 403; app origin + JSON → allowed.

## Abuse protection

| Limiter (Workers Rate Limiting binding) | Limit | Key |
|---|---|---|
| `AUTH_LIMITER` (register, login) | 10 / 60 s | IP (`CF-Connecting-IP`) |
| `DEMO_LIMITER` (demo start) | 3 / 60 s | IP |
| `API_LIMITER` (all `/api/v1/*`, `/api/warm`, `/api/ready`) | 120 / 60 s | user when signed in, else IP |
| `AI_LIMITER` (Phase 5) | 6 / 60 s | user |

Over the limit: `429 RATE_LIMITED` with `Retry-After: 60`. Cloudflare documents these limits as approximate and per location, which suits abuse protection. If a binding is missing or errors, the request is allowed and `rate_limiter_missing` / `rate_limiter_error` is logged, so a limiter outage cannot take the app down. Whether the binding works on Workers Free is confirmed at the first deploy (Phase 9).

Other limits: JSON bodies over 64 KB get `413`; at most `DEMO_ACTIVE_CAP` (default 300) live demo workspaces, checked inside Postgres under an advisory lock; extra visitors get `503 DEMO_CAPACITY_REACHED` with a friendly message.

## AI safety

- **AI never writes data.** Every AI route returns a draft that the user reviews and saves through the normal, permission-checked API.
- **Untrusted input is labelled as data.** The v1 system prompts are kept verbatim; user text is wrapped in tags or JSON and the prompts tell the model to ignore instructions inside it (prompt injection).
- **Strict output validation.** Model output must pass strict Zod schemas (unknown fields rejected, length and enum limits) plus code checks: analyze step numbers must exist; hybrid notes must cover exactly the rule-found issues; recommendations are stripped of invented deadlines and of filler about healthy metrics. Anything that fails gets the deterministic rules instead.
- **Honest labelling.** Every AI-route answer has `source: "ai" | "rules"`, shown as "AI-generated" or "Rule-based".
- **Cost and abuse limits.** 6 AI requests/min per user, and daily neuron budgets per user (300), per demo user (150) and global (5,000), with a worst case reserved before each call. A 90 s hard timeout per call; no retry after provider errors or timeouts.
- **Logs** record only operation, model, outcome, token counts and estimated neurons, never prompts, outputs or business data. Raw provider errors never reach the browser.

## Demo isolation

Demo users have no password, and a database trigger stops demo users and real workspaces from ever mixing. The 6-hourly cron runs `cleanup_expired()`, which deletes expired demo workspaces, then their users, then expired sessions, in one transaction.

## Errors and logging

- Every error is `{ "error": { "code", "message", "details"?, "requestId" } }`. Unexpected errors return a generic 500, and database outages a friendly 503.
- Database errors are reduced to `DbError` (SQLSTATE + constraint name). SQL text, parameters and server messages are dropped before anything can be logged.
- Logs are JSON events with request ID, error class or SQLSTATE only. Never bodies, passwords, tokens, cookies or emails.
- API responses: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`. Static assets: strict CSP and related headers from `public/_headers`.
