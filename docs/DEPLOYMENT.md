# Deployment

Status: **deployed once** (2026-11-27) to `https://doingall.austinyap0321.workers.dev`. The checklist below is what was followed; the record of what happened is at the end. Every later deploy needs Austin's explicit approval (`approved: deploy`).

## Pre-deploy checklist (Phase 9)

1. `npm.cmd run check` passes and `npm.cmd run test:e2e` passes.
2. **Clean build** (Austin's decision, 2026-11-25): delete `dist/` and rebuild, so nothing stale or local is packaged.
   ```powershell
   Set-Location "C:\CP 2.0\DoingAll-v2"
   Remove-Item -Recurse -Force dist   # build output only, recreated by the next command
   npm.cmd run deploy:dry
   ```
3. **Re-confirm `.dev.vars` is not uploaded.**
   - `dist/client/.assetsignore` lists `.dev.vars` and `wrangler.json`.
   - The dry-run binding table shows **no** `DATABASE_URL` and `APP_ENV ("production")`.
   - `dist/client` contains only public files (`index.html`, `assets/*`, `favicon.svg`, `_headers`, …).
4. Read-only check that the account still has a free Cron Trigger slot (Free plan: 5 per account), and that `doingall` is still unused.
5. Recheck Workers Logs pricing (Cloudflare Observability pricing applies from 2026-12-01).
6. Production database: Neon **`production`** branch migrated. Neon names its default branch `production`; the brief calls it `main`. The local `dev` branch is a child of it, with auto-delete turned off. (`db:migrate` with a temporary env file and `--confirm-endpoint`), then `db:check` against it.
7. `npx.cmd wrangler secret put DATABASE_URL`, typed by Austin.

8. **Link-preview files:** `public/og-image.png` matches the current landing hero (`npm.cmd run og:image`).
9. **The production URL is written in four places** (static files cannot read configuration): `APP_ORIGIN` in `wrangler.jsonc`, `SITE_URL` in `src/lib/site.ts`, and the absolute URLs in `index.html`, `public/robots.txt` and `public/sitemap.xml`. If the Worker's URL ever changes, update all of them (the `seo` E2E test checks `index.html`, `robots.txt` and the sitemap).

## Record of the first deployment (2026-11-27)

### Order that was used
1. **Local prep** (commit `943cafc`): a deploy guard, a smoke test, a login-timing script and an endpoint-id comparison tool, plus a test for broken rate-limit bindings.
2. **Database first:** the temporary file `.env.prod-migrate` held the pooled string for the Neon `production` branch (endpoint `<production-endpoint-id>`). `npm.cmd run db:target -- --env-file .dev.vars --env-file .env.prod-migrate` compared the two files **without connecting** and said DIFFERENT (dev is `<dev-endpoint-id>`). A first attempt held the dev string by mistake; the comparison caught it. Then `db:migrate ... --confirm-endpoint <production-endpoint-id>` applied 0001 to 0004, `db:check` passed (8 pass, 0 warn, 0 fail, all tables empty), and the file was deleted.
3. **Deploy before the secret** (Austin's choice): `npm.cmd run deploy`. The guard deleted `dist/doingall/.dev.vars` and scanned 74 files first.
4. **Secret last:** `npx.cmd wrangler secret put DATABASE_URL --name doingall`, typed by Austin.

### Versions
| Version ID | What it is |
|---|---|
| `47b0b15b-f70b-468a-823d-3d8f50c51f51` | First upload (2026-11-27 15:16 UTC), no database secret yet |
| `6391d381-0ca3-42b8-a2bf-a03d652d3f1b` | "Secret Change" (15:48 UTC): **the version serving 100% of traffic** |

Bindings (names only): `AI`, `AUTH_LIMITER`, `DEMO_LIMITER`, `API_LIMITER`, `AI_LIMITER`, and the variables `APP_ENV`, `APP_ORIGIN`, `AI_MODEL`, `AI_DAILY_GLOBAL_NEURONS`, `AI_DAILY_USER_NEURONS`, `AI_DAILY_DEMO_NEURONS`, `DEMO_ACTIVE_CAP`. Cron: `17 */6 * * *`. `DATABASE_URL` is a secret and is not listed in `wrangler.jsonc`.

### The deploy guard
`npm.cmd run deploy` and `deploy:dry` run `scripts/deploy-guard.ts` between the build and wrangler. It deletes `dist/doingall/.dev.vars` (a copy of the local env file that the Vite plugin leaves for `vite preview`) and stops the deploy if anything under `dist/` is a secret-looking file, contains a value from any local `.dev.vars*` or `.env*` file (including `.env.prod-migrate`) or looks like a credential, or if the generated config is not the Worker `doingall` in production mode (it also refuses the four v1 Worker names). It prints file names and variable names, never values. The deletion is **not** part of plain `npm.cmd run build`, because `vite preview` needs that file to reach the database.

### Rollback
- The **first version has nothing to roll back to**, so `wrangler rollback` does not apply yet.
- **Now that there are two versions** (`47b0b15b…` had no database secret, so it is not a useful target), the practical fallback is to **deploy a fixed build**: fix, `npm.cmd run check`, then `npm.cmd run deploy` (with Austin's approval).
- From the second real deploy onwards, `npx.cmd wrangler rollback <previous-version-id> --name doingall` returns to the previous version. Look up ids with `npx.cmd wrangler deployments list --name doingall`.
- Rolling back never touches the database. Migrations are forward-only: a schema change needs its own plan.

### Production checks (2026-11-27)
- **Smoke test** (`npm.cmd run smoke -- https://doingall.austinyap0321.workers.dev --require-ai --probe-rate-limit`): 12 of 12 passed. Health, ready (database reachable), landing HTML with canonical and Open Graph tags, `og-image.png` (236 KB PNG), static security headers including `X-Robots-Tag` on `/app/`, a write with a foreign Origin refused (403), demo start, a customer created and read back, one AI call (`source=ai`, 7 steps, 14.0 s), logout (then 401), a JSON 404 for an unknown API path, and the rate limiter blocking (3 of 14 bad logins got 429).
- **Files:** 69 of 69 uploaded asset files are byte-identical when fetched from production. wrangler reports "72 files" because it counts the `assets/` folder; `.assetsignore` and `_headers` are not uploaded as assets (`_headers` is applied, as the live headers show). `/index.html` answers a 307 redirect to `/`, which is Workers' default.
- **Sign-in time** (`npm.cmd run timing`, 3 runs per scenario, 6-minute idle gaps, measured from Austin's machine at 16:09 to 16:51 UTC, clear of the 18:17 UTC cron):

  | Scenario | Runs (ms) | Median | Target | Result |
  |---|---|---|---|---|
  | Warm database | 177, 142, 128 | **142** | under 1,000 ms | meets |
  | Cold, with pre-warm (open page, wait 5 s) | 238, 212, 440 | **238** | feels like warm | meets |
  | Cold, no pre-warm | 1,031, 1,354, 1,018 | **1,031** | under 2,000 ms | meets |

  Each timed sign-in reuses an open connection (a health call first), as a browser that has loaded the page would.
- **Lighthouse mobile** on the live landing page (Lighthouse 13.6.0), before the hero performance fix: Performance **87** (the other run 79), Accessibility **100**, Best Practices **100**, SEO **100**; LCP 1.1 s, CLS 0, TBT 330 ms. **Performance misses the brief's target of 90.** Cause and fix below.

### Open items
1. **Hero performance fix is committed locally (`89af05d`) and NOT deployed.** Locally on a production preview it takes Lighthouse performance from 69/72 to 99/99 (TBT 1,980/1,500 ms to 20 ms, Rendering about 1.3 s to about 70 ms). Trade-off: FCP/LCP rose from 0.6 to 0.7 s to about 1.1 s. It reaches production only with a second deploy, which needs Austin's approval. After that deploy, rerun Lighthouse against the live site, because the numbers above are from a local preview.
2. **Worker CPU time per request** (limit 10 ms) is **not measured**. Read the CPU time chart (percentiles for the whole Worker) in the Cloudflare dashboard under Workers & Pages, `doingall`, Metrics, and record p50, p99 and max here.
3. **Test data left in production:** one demo workspace from the smoke test (removed by the 6-hourly cleanup within 24 hours) and one throw-away account from the timing run, which Austin deletes in the Neon SQL editor (`production` branch):
   ```sql
   delete from app_users where email = 'timing-mwz6fgnl-c2fh@example.test';
   ```
4. **Neon compute hours:** nothing was measured. Watch the month's CU-hours in the Neon console (the estimate in `FREE-TIER.md` is a worst case of about 65 of 100).
5. wrangler has a newer version (4.169.0). Deliberately not updated during the deploy.
