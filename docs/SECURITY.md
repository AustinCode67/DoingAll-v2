# Security

Status: **Phase 8 review done** (2026-11-27). The sections up to "Errors and logging" describe the Phase 3 design (authentication, sessions, CSRF, abuse protection). The "Phase 8 review" section at the end covers headers, CSP, XSS, SQL injection, IDOR, secrets, error leaks and the dependency audit. The review was done on a local build. Parts of it were later confirmed on the live site after the deploys of 2026-11-27 (the security headers, the refusal of writes from a foreign `Origin`, and the rate limiter); those results are noted below and recorded in `docs/DEPLOYMENT.md`.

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

Over the limit: `429 RATE_LIMITED` with `Retry-After: 60`. Cloudflare documents these limits as approximate and per location, which suits abuse protection. If a binding is missing or errors, the request is allowed and `rate_limiter_missing` / `rate_limiter_error` is logged, so a limiter outage cannot take the app down. **Verified on Workers Free (2026-11-27):** the deploys accepted all four limiters, and in the production smoke test after each of the three deploys the AUTH limiter blocked repeated bad logins from one IP (3, 3 and 2 of 14 attempts got `429`; not exactly 4, because the limits are approximate). The DEMO, API and AI limiters were not probed on the live site.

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

## Phase 8 review (2026-11-27)

How this was checked: `curl.exe -I` against the production build (`npm.cmd run preview:e2e`), the full Playwright suite against that same build (so the CSP is enforced), source searches, and a read of every route's SQL. These checks were run locally. **On the live site** (`workers.dev`, 2026-11-27), the production smoke test after each of the three deploys passed its check of the static security headers, including `X-Robots-Tag` on `/app/`, and its check that a write with a foreign `Origin` is refused with `403` (details in `docs/DEPLOYMENT.md`). The CSP-enforcing Playwright suite has only been run against the local production build.

### Response headers (seen with `curl.exe -I`)

| Response | Headers present |
|---|---|
| Static files (`/`, `/assets/*`, `/og-image.png`, `/robots.txt`) | `Content-Security-Policy`, `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera, microphone, geolocation, payment, usb and browsing-topics all off), `Cross-Origin-Opener-Policy: same-origin` |
| `/assets/*` | the above plus `Cache-Control: public, max-age=31536000, immutable` |
| `/app/*` | the above plus `X-Robots-Tag: noindex, nofollow` |
| `/api/*` (JSON) | `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Request-Id` |

API responses carry no CSP or HSTS on purpose: they are JSON and never rendered as pages, and `nosniff` stops a browser treating them as anything else.

### Content-Security-Policy

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:;
connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'
```

- **Scripts** come only from our own origin: no inline scripts, no `eval`, no third-party scripts. An injected `<script>` or `onclick` would not run.
- **Everything else** (images, fetch, fonts, forms) is limited to our origin. System fonts only, so nothing external is ever requested.
- **`style-src 'unsafe-inline'` is the one loosening.** The brief requires it, and the React app uses inline `style` attributes (for example the landing diagram's grid placement and progress bars). Inline styles cannot run code; the remaining risk is CSS-only tricks such as restyling content, and there is no way to inject markup in the first place (see XSS).
- **Verified:** the Playwright suite fails on any console error, which includes CSP violations. It passed against the production build for every public page and for both end-to-end journeys (demo and registered).
- `frame-ancestors 'none'` and `X-Frame-Options: DENY` stop the app being embedded (clickjacking).

### XSS

- `src/` and `worker/` contain no `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `eval`, `new Function`, `document.write` or `javascript:` URLs (searched). React escapes all text.
- User text (customer names, task titles, workflow text, AI drafts) is only ever rendered as text. The only `href` built from data is the error-summary anchor (`#fieldName`, with names fixed in code).
- `?next=` after sign-in goes through `safeNext()`: only same-site paths, never `//host` or `https://…` (unit-tested), so it cannot be an open redirect.
- The invitation token travels in the URL **fragment** (never sent to a server), is moved into `sessionStorage` and removed after use.
- No `localStorage`. The session is an `HttpOnly` cookie that scripts cannot read.

### SQL injection

- Every value reaches Postgres as a `$n` parameter through `sql.query(text, params)` or `sql.transaction([...])`. No call site builds SQL from request data (searched for template-literal SQL).
- The only strings interpolated into SQL are fixed fragments written in code (`worker/lib/sql.ts`: `taskJson`, `customerJson`, table aliases). User-chosen options such as `sort` are checked against an allow-list (`enumParam`) before they pick between fixed queries.
- Search text becomes an `ILIKE` pattern with `%`, `_` and `\` escaped (`searchPattern`), so a search cannot act as a wildcard.
- Path ids must be UUIDs, otherwise the answer is `404` before any query runs.

### IDOR (reaching another workspace's data)

- Every `/organizations/:orgId/*` request passes `requireMembership` (a membership lookup). A non-member, and a malformed id, both get **404**, so the existence of a workspace is not revealed.
- Every query in those routes **also** filters by `organization_id` (read through `customers`, `tasks`, `workflows`, `runs`, `team` and `organizations`). A task, customer, workflow, run or invitation id from another workspace therefore returns 404 even for a member of this one. `tests/worker/business/permissions.test.ts` and `tests/worker/db/schema.test.ts` cover cross-workspace ids and the composite foreign keys that stop workspaces mixing inside the database.
- Roles are checked on the server for every route (`allow('read' | 'write' | 'owner')`). `docs/PERMISSIONS.md` is generated from the same matrix the tests check.

### Secrets

- No `.env`, `.dev.vars`, `*.pem` or `*.key` file is tracked (`git ls-files`). `DATABASE_URL` is read only from `.dev.vars` (local) or a Worker secret (production). `wrangler.jsonc` holds only non-secret variables.
- A search of tracked files for connection strings and token patterns finds only two fake strings (`postgres://user:pw@host/db`) inside tests that prove error messages are scrubbed.
- No `VITE_*` variable exists, and the browser bundle contains no configuration beyond the public site URL.

### Error leaks

- All errors use one JSON shape. Unexpected errors return a generic 500, and database trouble a friendly 503. Database errors are reduced to a SQLSTATE and constraint name before logging, so SQL text, parameters and server messages cannot leak (`tests/worker/db/db-errors.test.ts`, `tests/worker/health.test.ts`).
- Logs never contain bodies, passwords, tokens, cookies or e-mail addresses. `wrangler.jsonc` also redacts query strings from Workers Logs.
- Unknown `/api/*` paths return a JSON 404, not an HTML page.

### Dependencies

`npm.cmd audit --omit=dev` and `npm.cmd audit`: **0 vulnerabilities** (2026-11-27). Newer patch versions exist for `hono` (4.13.23), `vite` (8.4.0), `vitest`, `lucide-react` and `@cloudflare/vite-plugin`. None fixes an advisory, and all stay pinned until a deliberate upgrade. `@electric-sql/pglite` stays on 0.5.17 on purpose (Postgres 18.7, the same as Neon).

### Accepted risks and open items

- **Rate limiting on Workers Free works, but only approximately.** Verified on the live site on 2026-11-27: the deploys accepted all four limiters, and in the production smoke tests the AUTH limiter blocked repeated bad logins from one IP (3, 3 and 2 of 14 attempts got `429`). Cloudflare documents these limits as approximate and per location, so they slow abuse down rather than enforce an exact count, and only the AUTH limiter has been seen blocking on the live site. The code still lets the request through if a binding is ever missing or erroring, so a limiter outage cannot take the app down, but abuse protection would be off until it is back.
- **E-mail addresses are not verified.** The invitation token (a secret shown once to the Owner) is the real protection. The matching-e-mail rule is an extra consent check, not proof of ownership.
- **Registration reveals that an e-mail is taken** (`409`), as v1 did. It is rate limited.
- **`style-src 'unsafe-inline'`** (see above).
- **HSTS on `workers.dev`:** our `_headers` sends the header, but `workers.dev` is Cloudflare's domain, so there is no preload or subdomain control.
- **Not covered:** a penetration test, load testing, and automated dependency alerts (the code is on GitHub now, but whether GitHub's dependency alerts are switched on has not been checked).
