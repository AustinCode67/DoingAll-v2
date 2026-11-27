# Deployment

Status: **deployed three times** (2026-11-27) to `https://doingall.austinyap0321.workers.dev`; the live version is `6f4ab453-7407-4de2-959c-8e25b117becd`. The checklist below is what was followed for the first deploy; the record of what happened is at the end. Every later deploy needs Austin's explicit approval (`approved: deploy`).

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
6. Production database: Neon **`production`** branch migrated. Neon names its default branch `production`; the original plan called it `main`. The local `dev` branch is a child of it, with auto-delete turned off. (`db:migrate` with a temporary env file and `--confirm-endpoint`), then `db:check` against it.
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
| `6391d381-0ca3-42b8-a2bf-a03d652d3f1b` | "Secret Change" (15:48 UTC): the first code plus the database secret. The older fallback. |
| `78ec0342-d3bc-46ff-ad91-9778df228a82` | Second deploy (17:10 UTC), commit `89af05d` hero performance plus the docs commit: **the previous version, and the rollback target for the third deploy** |
| `6f4ab453-7407-4de2-959c-8e25b117becd` | Third deploy (19:49 UTC), commit `0cd6edd`: landing copy, footer "v2 source" link, hero diagram fix, docs: **the version serving 100% of traffic** |

Bindings (names only): `AI`, `AUTH_LIMITER`, `DEMO_LIMITER`, `API_LIMITER`, `AI_LIMITER`, and the variables `APP_ENV`, `APP_ORIGIN`, `AI_MODEL`, `AI_DAILY_GLOBAL_NEURONS`, `AI_DAILY_USER_NEURONS`, `AI_DAILY_DEMO_NEURONS`, `DEMO_ACTIVE_CAP`. Cron: `17 */6 * * *`. `DATABASE_URL` is a secret and is not listed in `wrangler.jsonc`.

### The deploy guard
`npm.cmd run deploy` and `deploy:dry` run `scripts/deploy-guard.ts` between the build and wrangler. It deletes `dist/doingall/.dev.vars` (a copy of the local env file that the Vite plugin leaves for `vite preview`) and stops the deploy if anything under `dist/` is a secret-looking file, contains a value from any local `.dev.vars*` or `.env*` file (including `.env.prod-migrate`) or looks like a credential, or if the generated config is not the Worker `doingall` in production mode (it also refuses the four v1 Worker names). It prints file names and variable names, never values. The deletion is **not** part of plain `npm.cmd run build`, because `vite preview` needs that file to reach the database.

### Rollback
- **To undo the third deploy** (back to the second deploy's code, which has the database secret):
  ```powershell
  npx.cmd wrangler rollback 78ec0342-d3bc-46ff-ad91-9778df228a82 --name doingall
  ```
- **To go back further** (the first code, which also has the database secret):
  ```powershell
  npx.cmd wrangler rollback 6391d381-0ca3-42b8-a2bf-a03d652d3f1b --name doingall
  ```
  Version `47b0b15b…` is not a useful target: it was uploaded before the secret existed, so the API would answer 503.
- Look up version ids any time with `npx.cmd wrangler deployments list --name doingall`.
- Rolling back never touches the database. Migrations are forward-only: a schema change needs its own plan, and rolling the code back across a schema change is not safe.
- The first deploy had nothing to roll back to. If a bad build ever ships and no good version exists, the fallback is to deploy a fixed build: `npm.cmd run check`, then `npm.cmd run deploy` (with Austin's approval).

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
- **Lighthouse mobile** on the live landing page (Lighthouse 13.6.0), before the hero performance fix: Performance **87** (the other run 79), Accessibility **100**, Best Practices **100**, SEO **100**; LCP 1.1 s, CLS 0, TBT 330 ms. **Performance misses my target of 90.** Cause and fix below.

### Second deployment: the hero performance fix (2026-11-27, 17:10 UTC)
- **What shipped:** commit `89af05d` (hero animations on transform and opacity only, orbit as separate GPU layers, pause while off screen) and the docs commit `4ad7d85`. Nothing else. Version `78ec0342-d3bc-46ff-ad91-9778df228a82`. Only the 29 changed asset files were uploaded (40 were already there); Worker startup 55 ms. The deploy guard passed again.
- **Smoke test on the new version:** 12 of 12 passed again (AI call `source=ai`, 8 steps, 15.1 s; the rate limiter blocked 3 of 14 bad logins). The database secret carried over automatically.
- **Lighthouse mobile on the live site, same machine and settings as before:**

  | Run | Performance | Accessibility | Best Practices | SEO | FCP | LCP | CLS | TBT | Speed Index | Rendering |
  |---|---|---|---|---|---|---|---|---|---|---|
  | before, run 1 | 79 | 100 | 100 | 100 | 0.8 s | 0.8 s | 0 | 730 ms | 4.7 s | 1,166 ms |
  | before, run 2 | **87** | 100 | 100 | 100 | 1.1 s | 1.1 s | 0 | 330 ms | 6.2 s | 1,468 ms |
  | **after, run 1 (better)** | **86** | **100** | **100** | **100** | **0.8 s** | **0.8 s** | **0** | **500 ms** | **3.9 s** | **69 ms** |
  | after, run 2 | 85 | 100 | 100 | 100 | 0.8 s | 0.8 s | 0 | 530 ms | 3.5 s | 72 ms |

- **Result: the Performance score did not improve (86 against 87), and my target of 90 is still missed.** The fix did what it was meant to: Rendering fell from 1.2–1.5 s to about 70 ms and Speed Index improved from 4.7–6.2 s to 3.5–3.9 s. Accessibility, Best Practices and SEO are unchanged and above target.
- **Why TBT is still 500 ms, and why the local numbers were misleading:** the long tasks (about 300 ms of style and layout at roughly 0.8 s, then about 180 ms and 100–160 ms more) are the same on the live site and in the local preview. Total Blocking Time only counts tasks after First Contentful Paint. On the live site FCP is 0.8 s, so those tasks count (TBT 500 ms). In the local preview FCP came later (1.1 to 1.4 s), so the same tasks fell before FCP and TBT read 20 ms. The local "99" was therefore partly an artifact of when FCP happened, not a smaller amount of work. The remaining cost is laying out the whole long landing page at once (Style & Layout about 400 ms plus about 650 ms "Other"), not the animations.
- **Next step, if the 90 target matters:** skip rendering below-the-fold sections until they are near the viewport (`content-visibility: auto` with a size estimate), and re-measure on the live site, not on a local preview. It needs a test change, because axe and the 44 px check could stop seeing skipped sections unless the tests switch it off, so it was not done here.

### Third deployment: copy, footer link and hero diagram (2026-11-27, 19:49 UTC)
- **What shipped:** commits `9954d3d` (both demo buttons say "Try the live demo", the badge says "Free to try, no card needed", the header button hidden below 520 px), `d50977a` (the footer "v2 source" link and the README clone URL) and `0cd6edd` (hero diagram: wider gaps, equal-height rows, orbit clipped to the diagram), plus the docs. Version `6f4ab453-7407-4de2-959c-8e25b117becd`. Only the 29 changed asset files were uploaded (40 were already there); Worker startup 67 ms.
- **Checks before the deploy:** the tree was clean and in sync with `origin/main` at `0cd6edd`; `wrangler whoami` showed the single account whose ID ends `07ca23`; `npm.cmd run check` passed (340 tests, landing JS 106.48 KB gzip); `db:target` on `.dev.vars` and a temporary production env file said DIFFERENT and showed the production endpoint (`<production-endpoint-id>`, the one recorded in the migration steps above).
- **Deploy:** one run of `npm.cmd run deploy` (build, deploy guard, wrangler). The guard deleted the build's `dist/doingall/.dev.vars` copy and passed (74 files scanned, including a scan for the production connection string).
- **Smoke test on the new version** (`npm.cmd run smoke -- https://doingall.austinyap0321.workers.dev --require-ai --probe-rate-limit`): **12 of 12 passed**. The AI call answered `source=ai` with 7 steps in 12.8 s, and the rate limiter blocked 2 of 14 bad logins (the limits are approximate).
- **Live page checks:** the raw HTML has the canonical, Open Graph and Twitter tags with absolute URLs; `/og-image.png` returns 200 as a PNG (236 KB); the served entry script has the same file name as the local build; in a browser the header and hero buttons both read "Try the live demo", the badge reads "Free to try, no card needed", the footer links to the portfolio and to `https://github.com/AustinCode67/DoingAll-v2`, and the "D" emblem is 63 px with 20 px of clear space to the cards.
- **Production database after the smoke test** (`db:check`, read only): 8 pass, 0 warn, 0 fail; 4 active demo workspaces with their users and AI-usage rows. Those rows can only have been written by the live Worker, so its database secret points at the production endpoint. The temporary production env file was deleted afterwards.
- **Not re-measured:** Lighthouse and Worker CPU. The earlier numbers (Lighthouse Performance 86, CPU P99 4.01 ms) are from the second deploy's code.

### Open items
1. **Lighthouse Performance is 86 live (target 90).** See above. Not deployed: any further change, which would need its own approval.
2. **WATCH ITEM: Worker CPU time per request** (limit 10 ms on Workers Free). Measured by Austin in the Cloudflare dashboard (Workers & Pages, `doingall`, Metrics), last 24 hours, read on 2026-11-28: **90 invocations, 0 errors**.

   | Percentile | CPU time |
   |---|---|
   | P50 | **1.41 ms** |
   | P90 | **2.85 ms** |
   | P99 | **4.01 ms** |
   | P999 chart | a **short peak near 9 ms**, cause **not identified** |

   Typical requests use well under a third of the limit, but the peak leaves only about 1 ms of margin. Read these numbers with care: the sample is small (90 invocations, so P99 and P999 each rest on one or two requests), the traffic was very likely mostly our own tests (smoke tests, Lighthouse, timing runs), and the dashboard shows the **whole Worker, not per route**.

   What to do:
   1. **Re-check after a few days of normal use** and record the new P50, P99 and peak here.
   2. **Look at the Worker's errors for CPU-limit failures** (Cloudflare reports them as error 1102, "Worker exceeded resource limits"). Zero so far.
   3. **If the peak repeats**, find the heaviest route from Workers Logs / Observability events (check whether they carry the CPU time per invocation) and consider lazy-loading the AI and Zod code or trimming that route.
3. **Test data in production: cleaned up.** The throw-away account from the timing run was deleted by Austin in the Neon SQL editor (`production` branch); a count afterwards showed 0 matching accounts. The demo workspaces from the smoke tests are removed by the 6-hourly cleanup within 24 hours of each test.
4. **Neon compute hours:** nothing was measured. Watch the month's CU-hours in the Neon console (the estimate in `FREE-TIER.md` is a worst case of about 65 of 100).
5. wrangler has a newer version (4.169.0). Deliberately not updated during the deploy.
6. **Phone click-through is still pending** (Austin to test the live site on a real phone: demo start, a few screens, the drawer menu, the sign-in form). Everything else in the checks above ran from a desktop browser or from scripts.
