# Changelog

## Phase 10: publish for companies (2026-11-28)
- **README.md** for recruiters: what DoingAll is, two screenshots, the live URL and the "Try the live demo" steps, features, stack, a short architecture summary, honest results (327 unit and API tests, 165 end-to-end tests passing with 3 production-only skips, Lighthouse 86 / 100 / 100 / 100, sign-in times, Worker CPU), the free-tier budget marked as estimates, security summary, how to run it locally, known limits. Every figure comes from a run or from the docs.
- **LICENSE:** MIT, "Copyright (c) 2026 Austin" (chosen by Austin). No CONTRIBUTING file: this is a portfolio project that does not ask for contributions.
- **Landing page:** "Software Engineering student at Sunway University" added under the "Built by Austin" heading and to the footer. The footer links to v1 (repository and demo) stay hidden, and a test now checks that nothing on the landing page links to v1.
- **Publish-safety scan** (current files, all 17 commits, commit metadata): no local secret value, token, key or secret-looking file anywhere in the files or the history; the only credential-shaped strings are fake values in tests. Items left for Austin to decide before publishing are listed in the hand-over for `approved: github`.
- **Third deploy** (version `6f4ab453-7407-4de2-959c-8e25b117becd`, 2026-11-27 19:49 UTC) put the copy changes, the footer "v2 source" link and the hero diagram fix on the live site. Smoke test 12 of 12; the live page was checked for the tags, the new copy and the diagram geometry (details in `docs/DEPLOYMENT.md`). Lighthouse and Worker CPU have not been re-measured since.
- **Copy:** the header demo button now says "Try the live demo" like the hero button (it uses the component's default label, so they cannot drift apart), and the hero badge says "Free to try, no card needed" instead of "Free to try: RM0" (RM0 describes the hosting cost, not the visitor offer). The longer label needs 481 px next to the logo and "Log in" (it wrapped at 480 px, caught by a new test), so the header button is now hidden below 520 px instead of 480 px; the hero button is the demo entry there.
- **Hero diagram decluttered:** the gaps between the four cards are wider (80 px across, 64 px down, up from 48 and 32) and the two card rows are always the same height, so the crossing of the gaps is the exact centre. The orbit now lives inside the diagram's own box, is sized to that box's height and is clipped to it, so the "D" emblem (63 px) is fully visible with at least 12 px (measured 20 px) of clear space to the cards and no ring or dot can reach past the outer card edges. Rings and dots still pass behind the cards and show through the gaps. In the stacked layout below 768 px the orbit is hidden (there is no room for the emblem between the cards). Card text size is unchanged.
- **Published on GitHub:** https://github.com/AustinCode67/DoingAll-v2 (public, MIT). `V2_REPO_URL` is set, so the footer shows a "v2 source" link (live since the third deploy), and the README has the real clone URL. The v1 repository and demo stay unlinked.
- **Docs corrected:** the throw-away timing account was already deleted by Austin; the phone click-through was still pending at that time (it was completed on 2026-11-28, see the "Real-phone click-through done" line below).
- **Publish prep:** the AI working-notes files (`CLAUDE.md`, `docs/V2_BRIEF.md`) are no longer part of the repository (ignored, kept on disk), and the docs no longer refer to them. The Neon endpoint ids are placeholders in the docs and are no longer in the code: the browser-test cleanup now deletes only when `DATABASE_URL` matches the dev endpoint declared as `E2E_DB_ENDPOINT` in the developer's own `.dev.vars` (rule in `scripts/lib/e2e-target.ts`, 13 tests), and skips when it is missing. The local history was rewritten before publication to take those files, the private v1 URL and the endpoint ids out of every commit; commit messages and dates are unchanged.
- **Real-phone click-through done:** on 2026-11-28 Austin clicked through the live site on a real phone and found no problems.

## Phase 9: production deployment (closed 2026-11-28)
- **Deployed twice** (2026-11-27) to `https://doingall.austinyap0321.workers.dev` (Worker `doingall`, Neon `production` branch migrated). Versions, order of steps, rollback note and the production checks are in `docs/DEPLOYMENT.md`.
- **New safety tools:** a deploy guard (deletes the `.dev.vars` copy the build leaves in `dist/` and stops the deploy on any secret file, secret value or wrong Worker name), `db:target` (compares which Neon endpoint two env files point at, without connecting; it caught a wrong paste), a smoke test and a login-timing script.
- **Rate limiting fails open on anything that is not an explicit `success: false`**, so a missing, throwing or malformed binding can never block or 500 requests. Tests cover 7 failure variants across all four limiters.
- **Production results:** smoke test 12 of 12; sign-in median 142 ms warm, 238 ms cold with pre-warm, 1,031 ms cold without; the Rate Limiting binding, a Cron Trigger and Workers AI (granite) all work on Workers Free; Lighthouse mobile 87 / 100 / 100 / 100 (Performance misses the 90 target).
- **Hero performance fix** (commit `89af05d`): the orbit became separately rotated layers and the connector lights moved to transform/opacity-only animations, with an off-screen pause.
- **Second deploy** (version `78ec0342-d3bc-46ff-ad91-9778df228a82`, 17:10 UTC) shipped it. The smoke test passed 12 of 12 again. **Live Lighthouse mobile: 86 / 100 / 100 / 100 (second run 85), no better than the 87 before, and the Performance target of 90 is still missed.** Rendering fell from 1.2–1.5 s to about 70 ms and Speed Index improved, but TBT stays at 500 ms because FCP (0.8 s) comes before the page-wide layout work. The local-preview score of 99 was partly an artifact of a later FCP there, so local numbers should not be used for this target. Next idea: `content-visibility: auto` on below-the-fold sections, measured on the live site (see `DEPLOYMENT.md`).
- **Worker CPU measured** (dashboard, last 24 h, 90 invocations, 0 errors): P50 1.41 ms, P90 2.85 ms, P99 4.01 ms, short peak near 9 ms on the P999 chart (cause not identified) against the 10 ms limit. Recorded as a **watch item** with a re-check plan in `docs/DEPLOYMENT.md`.
- **Phase 9 is closed.** Everything planned for Phase 9 was done, with these results against the targets I set: sign-in times **met**; smoke checks **met** (12 of 12, twice); Lighthouse Accessibility, Best Practices and SEO **met**; Lighthouse Performance **missed** (86 against 90); Worker CPU **under the limit** with a watch item.
- **Carried forward (not blocking):** the Lighthouse Performance score of 90 (next idea: `content-visibility: auto`, measured live); the CPU watch item; Austin's click-through on a real phone (completed on 2026-11-28, no problems found); Phase 10 (README, GitHub, link preview) needs its own approvals. (The throw-away timing account was deleted by Austin; a count afterwards showed 0.)
- `docs/FREE-TIER.md`: the Workers Logs row now has the terms that apply from 1 Dec 2026 (Free: 0.5 GB/day, 7 days, ingestion stops at the limit, nothing billed), plus a section on what the first deploy showed.

## Phase 8: quality gate (2026-11-27)
- **Landing redesign** (before the gate, same uncommitted change set): new hero ("Plan work in minutes", one gradient word, workflow diagram of four glowing connected cards), three feature cards, a product section with a real screenshot of the fictional demo workspace in a browser-style frame, a "Team and roles" section with a plain-text role table, and a "Free to try, no card needed" badge instead of statistics. "DO MORE. MANAGE LESS." moved to the footer and the meta description. Gradient text contrast and the role table are checked by tests; the table is checked cell by cell against `shared/permissions.ts`. Everything honours `prefers-reduced-motion`. Landing JS: 106.19 KB gzip (budget 120 KB).
- **SEO and link previews:** static canonical, Open Graph and Twitter tags in `index.html` with absolute production URLs; `public/og-image.png` (1200×630, 236 KB, made from the real hero by `npm.cmd run og:image`); `robots.txt`, `sitemap.xml` (public pages only) and `site.webmanifest`; `X-Robots-Tag: noindex, nofollow` on `/app/*` in addition to each workspace screen's `noindex` meta tag.
- **Security review** (`docs/SECURITY.md`): headers seen with `curl.exe -I` on the production build; CSP verified by the full E2E run against that build; XSS, SQL injection, IDOR, secrets and error-leak review with no findings; `npm audit` shows 0 vulnerabilities.
- **Bug found by the gate and fixed:** adding a second `noindex` meta tag in the app router duplicated the one every workspace screen already sets. The production-build E2E run caught it (15 tests); the duplicate was removed.
- **Docs:** `FREE-TIER.md` has a measured/assumed usage estimate for 50 visitors a day (Neon compute is the tightest limit, about 65 of 100 CU-hours in the worst case); `ARCHITECTURE.md` has a Mermaid diagram, request path and decisions.
- **Results (local):** `npm.cmd run check` passes (291 unit tests, build, bundle budget). Full Playwright run: 161 passed and 3 skipped on `vite dev`; 152 passed and 6 skipped on the production build (the skips are checks that only apply to one of the two servers). **Not done here:** Lighthouse and the production CPU/latency numbers need the deployed site (Phase 9).

## Phase 7: workspace UI (2026-11-27)
- App shell: skip link, header, sidebar that becomes a focus-trapped **drawer below 768 px**, demo banner (always visible, with Reset demo), focus moves to the page content after navigating.
- Screens: workspace picker and create, dashboard (KPIs link to filtered lists; status chart is text-first), customers, tasks (**list and board**, labelled status select instead of drag-only), workflow builder (1-20 steps, reorder by buttons, draft/activate/launch with a per-dialog `Idempotency-Key`), runs (progress follows task status, refreshes on tab focus, no polling), AI Studio, team and invitation links, reports, settings.
- AI Studio works on one reviewable draft: suggest or load a saved workflow, then refine, analyze and edit it, and save it as a normal draft. Every result shows "AI-generated" or "Rule-based". AI never writes data.
- Roles: OWNER/ADMIN/MEMBER decide what is shown (`can()` from `shared/permissions.ts`); the API enforces the same rules (tested: a member's API write gets 403).
- Each page is its own lazy chunk. The bundle check now follows nested lazy imports: largest page (AI Studio) needs 134.7 KB gzip against 200 KB; landing 103.7 KB against 120 KB.
- Filters, search and page live in the URL. A delayed search update can no longer undo a navigation (found by the full E2E run).
- Tests: demo journey and registered-user journey, axe on all 14 screens, five widths with screenshots, the mobile drawer, and 33 unit tests for the form and URL logic (`tests/app/`). See `docs/TESTING.md`.

## Phase 6: design system, landing and authentication UI (2026-11-26)
- Tokens, global styles and 15 accessible components (Button, Field, Dialog with focus trap, Toast, Table with card fallback, Tabs, Pagination, ...).
- Landing page with working "Try the live demo", login, register, join (token moved out of the URL) and 404.
- API client with the "Waking up the database..." notice after 1.5 s, one query retry, no mutation retries; `/api/warm` pre-warm at most once per 4 minutes.
- Playwright + axe: zero serious or critical findings, five widths, reduced motion, layout shift.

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
- Decision: Postgres 18 instead of the original plan's 17 (the Neon project was created on 18; tests use PGlite 0.5.17 = 18.7).

## Phase 1: scaffold and tooling (2026-11-25)
- Vite 8 + React 19 + TypeScript 7 app with `@cloudflare/vite-plugin`; Hono Worker exposing only `GET /api/health`.
- Standard JSON error format, JSON 404 for unknown `/api/*`, API security headers, request IDs.
- `public/_headers` with strict CSP, HSTS, frame/permissions policies and immutable `/assets/*` caching.
- Split tsconfigs (app / worker / node), oxlint, Vitest, Playwright, GitHub Actions CI (no secrets, no deploy).
- `wrangler.jsonc` with AI binding, 4 rate limiters, cron trigger, sampled observability; `AI_MODEL` placeholder `template-only`.

## Phase 0: setup (2026-11-24)
- Repository, project plan, working rules and verified free-tier limits.
