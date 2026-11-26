# Architecture

Status: **Phase 1**. The full write-up and Mermaid diagram are added in Phase 8.

## Shape

One Cloudflare Worker named `doingall`:

- **Static assets** (the React SPA in `dist/client`) are served by Workers Static Assets. They don't use Worker CPU, and unknown navigation paths fall back to `index.html`.
- **`/api/*`** always runs the Worker first (`run_worker_first`), handled by the Hono app in `worker/`.
- `public/_headers` sets the CSP and security headers on static responses. The Worker sets its own headers on API responses.

`@cloudflare/vite-plugin` runs the Worker inside `workerd` during `vite dev`/`vite preview` and builds both halves. `vite build` writes `dist/client` (assets) and `dist/doingall` (Worker + a generated `wrangler.json` that `wrangler deploy` picks up via `.wrangler/deploy/config.json`).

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

**Postgres version decision (2026-11-25):** the brief specified Postgres 17, but the Neon project `doingall-v2` was created on **18.7** (Neon's default), and `db:check` flagged it. Austin chose to switch to 18 rather than recreate the project, which gives an exact version match between tests (PGlite 0.5.17) and Neon.

`compatibility_date` is `2026-11-17`: the newest date the dev runtime (workerd 1.20261117.1) supports.

## Install scripts

npm 11 blocks dependency install scripts until reviewed. `esbuild` and `workerd` are **denied** in `package.json` → `allowScripts`. Their scripts only verify the platform binary (or download it if missing), and npm already installs those binaries through their optional platform packages. `dev`, `build`, `test`, `test:e2e` and `deploy:dry` all pass without them.
