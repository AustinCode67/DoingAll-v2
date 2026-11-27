# Architecture

Status: **deployed** (three times, 2026-11-27; see `DEPLOYMENT.md`). The diagrams below describe the code as built and tested locally, which is also what runs on the live site.

## Shape

One Cloudflare Worker named `doingall`:

- **Static assets** (the React SPA in `dist/client`) are served by Workers Static Assets. They don't use Worker CPU, and unknown navigation paths fall back to `index.html`.
- **`/api/*`** always runs the Worker first (`run_worker_first`), handled by the Hono app in `worker/`.
- `public/_headers` sets the CSP and security headers on static responses. The Worker sets its own headers on API responses.

`@cloudflare/vite-plugin` runs the Worker inside `workerd` during `vite dev`/`vite preview` and builds both halves. `vite build` writes `dist/client` (assets) and `dist/doingall` (Worker + a generated `wrangler.json` that `wrangler deploy` picks up via `.wrangler/deploy/config.json`).

## Diagram

```mermaid
flowchart LR
  B["Browser<br/>React 19 SPA"]

  subgraph W["Cloudflare Worker: doingall (Workers Free)"]
    direction TB
    A["Static assets<br/>dist/client, free and unlimited<br/>CSP + security headers from _headers"]
    H["Hono API at /api/*<br/>Origin and JSON checks, rate limits,<br/>sessions, roles, Zod validation"]
    C["Cron every 6 h<br/>cleanup_expired()"]
  end

  N[("Neon Postgres 18<br/>project doingall-v2, AWS Singapore<br/>bcrypt with pgcrypto, demo seeding in SQL")]
  AI["Workers AI binding<br/>granite-4.0-h-micro<br/>5,000 neurons/day budget"]
  RL["Workers Rate Limiting binding<br/>auth, demo, api, ai"]
  T["Deterministic templates<br/>rule-based fallback"]

  B -- "pages, JS, CSS, images" --> A
  B -- "JSON over HTTPS" --> H
  H -- "HTTP driver: sql.query / sql.transaction" --> N
  H --> RL
  H -- "suggest, analyze, recommendations" --> AI
  H -. "AI off, over budget or invalid output" .-> T
  C --> N
```

### Request path

1. **Static request** (HTML, JS, CSS, images): answered by Workers Static Assets. No Worker code runs, so it costs no CPU and no request quota. Unknown page paths fall back to `index.html` (single-page app).
2. **`/api/*` request**: always runs the Worker first (`run_worker_first`). The middleware order is: request ID and headers → database handle → `Origin` check (CSRF) → 64 KB body limit → session lookup → rate limit → route. Workspace routes then check membership and the role, and every query filters by `organization_id`.
3. **Login** is one SQL statement: find the user, run `crypt()` exactly once and create the session. Pre-warming (`GET /api/warm`) hides Neon's wake-up time while the visitor is typing.
4. **Demo start** is one SQL function call (`start_demo`) that creates the demo user, session and a fictional workspace inside Postgres. The cap on live demos is enforced in the same call under an advisory lock.
5. **AI calls** reserve a worst-case neuron cost first, call the model once (90 s timeout), validate the answer with strict Zod schemas and fall back to rules on any problem. Every answer is labelled `ai` or `rules`, and nothing is saved until the user saves it.

### Source layout

| Folder | What it holds |
|---|---|
| `src/` | React app. `app/` router and layout, `features/` per area (landing, auth, demo, workspace), `components/ui/` the component set, `styles/tokens.css` the design tokens |
| `worker/` | Hono API. `routes/`, `middleware/`, `auth/` (session SQL and cookie), `ai/` (contracts, prompts, templates), `db/` (Neon HTTP driver wrapper) |
| `shared/` | Zod schemas, API types and the permission matrix, used by both sides |
| `db/migrations/` | forward-only SQL, applied only by `npm.cmd run db:migrate` |
| `tests/` | `worker/` (API on PGlite), `app/` (pure logic), `e2e/` (Playwright + axe), `ai-eval/`, `neon/` |

### Key decisions and why

| Decision | Why |
|---|---|
| One Worker for pages and API | One deployment, one origin (no CORS), static files stay free |
| Neon over HTTP, not WebSockets | No connection to open per request; `sql.transaction([...])` gives atomic multi-statement writes |
| bcrypt inside Postgres | Workers Free allows 10 ms CPU per request; JavaScript bcrypt needs about 110–156 ms |
| Origin + JSON + SameSite instead of CSRF tokens | Same protection for a same-origin JSON API, with one fewer round trip (see `SECURITY.md`) |
| Pre-warm instead of keep-alive pings | Pings would burn Neon's 100 CU-hours; pre-warm only wakes it when someone arrives |
| AI is optional by design | Rules give the same output shape, so the demo never looks broken (see `FREE-TIER.md` for the neuron budget) |
| Demo data created in SQL | The Worker spends almost no CPU on seeding 50+ rows |

## TypeScript projects

| Config | Covers | Runtime types |
|---|---|---|
| `tsconfig.app.json` | `src/`, `shared/`, `tests/app/` | DOM + `vite/client` |
| `tsconfig.worker.json` | `worker/`, `shared/`, `tests/worker/` | `worker-configuration.d.ts` (from `wrangler types`) + `node` (nodejs_compat) |
| `tsconfig.node.json` | configs, `scripts/`, `tests/e2e/` | `node` (scripts run with Node type stripping) |

`npm.cmd run typecheck` runs `tsc -b` over all three. After changing `wrangler.jsonc`, rerun `npm.cmd run cf-typegen` and commit `worker-configuration.d.ts`.

## Exact versions (installed 2026-11-25, pinned in package.json + package-lock.json)

| Package | Version |
|---|---|
| Node (local) / npm | 24.21.0 / 11.19.0 |
| react, react-dom | 19.3.1 |
| hono | 4.13.22 |
| vite | 8.3.8 |
| @vitejs/plugin-react | 6.3.0 |
| @cloudflare/vite-plugin | 1.70.1 (bundles miniflare 5.20261117.0-beta / workerd 1.20261117.1) |
| wrangler | 4.168.0 (workerd 1.20261123.1) |
| typescript | 7.0.2 |
| vitest | 5.1.1 |
| @playwright/test | 1.65.1 |
| @axe-core/playwright | 4.14.1 |
| oxlint | 1.95.0 |
| @types/node | 24.19.2 (matches Node 24) |
| @types/react / @types/react-dom | 19.3.1 / 19.3.0 |

| zod | 4.6.7, used via **`zod/mini`** (same engine, tree-shakable API). The classic `zod` import made the Worker 114 KB gzip; `zod/mini` brought it to 87 KB. |
| @neondatabase/serverless | 1.2.1 (HTTP `sql.query()` / `sql.transaction([...])` in the Worker; WebSocket `Client` only in `scripts/migrate.ts`) |
| @electric-sql/pglite | **0.5.17**: deliberately not the latest (0.6.0 = Postgres 19). 0.5.17 runs **Postgres 18.7**, exactly the version of the Neon project. A test and `db:check` both assert major version 18. |

**Postgres version decision (2026-11-25):** the original plan specified Postgres 17, but the Neon project `doingall-v2` was created on **18.7** (Neon's default), and `db:check` flagged it. Austin chose to switch to 18 rather than recreate the project, which gives an exact version match between tests (PGlite 0.5.17) and Neon.

`compatibility_date` is `2026-11-17`: the newest date the dev runtime (workerd 1.20261117.1) supports.

## Install scripts

npm 11 blocks dependency install scripts until reviewed. `esbuild` and `workerd` are **denied** in `package.json` → `allowScripts`. Their scripts only verify the platform binary (or download it if missing), and npm already installs those binaries through their optional platform packages. `dev`, `build`, `test`, `test:e2e` and `deploy:dry` all pass without them.
