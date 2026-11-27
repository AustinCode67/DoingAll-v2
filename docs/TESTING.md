# Testing

PowerShell users: write `npm.cmd` and `npx.cmd`, and quote paths that contain spaces.

| What | Command | Needs |
|---|---|---|
| Everything fast (types, lint, unit tests, build, bundle budget) | `npm.cmd run check` | nothing |
| Unit tests only | `npm.cmd test` | nothing (PGlite runs Postgres 18 in memory) |
| Browser tests (E2E) against `vite dev` | `npm.cmd run test:e2e` | `.dev.vars` with the Neon **dev** branch URL |
| Browser tests against the production build | `npm.cmd run preview:e2e` in one terminal, then `$env:E2E_BASE_URL='http://localhost:5173'; npm.cmd run test:e2e` | same |
| Database integration tests | `npm.cmd run test:neon` | Neon dev branch |

Regenerating the link-preview image (run it whenever the landing hero changes): start `npm.cmd run dev`, then run `npm.cmd run og:image`. It fails if the PNG is over 300 KB.

Headers on the production build: `npm.cmd run preview:e2e`, then `curl.exe -I http://localhost:5173/`.

## What each layer covers

- **`tests/worker/`**: the API against a real Postgres engine (PGlite), including every route for every role.
- **`tests/app/`**: pure logic of the React app (form validation and error mapping, dates, URL helpers, retry rules).
- **`tests/e2e/`**: Playwright in Chromium with axe. Specs:
  - `journey-demo`: demo start → customer → task → status → AI-drafted workflow → save → activate → launch → run progress → invite link → logout.
  - `journey-registered`: register → workspace → invite → member limits (UI and API) → role change → removal → log back in.
  - `workspace-pages`: all 14 screens: axe, landmarks, skip link, five widths with screenshots, the mobile drawer.
  - `a11y`, `responsive`, `landing`, `components`, `smoke`, `auth`, `join`: public pages and shared components. `landing` also covers the gradient headline's contrast, the workflow diagram (text alternative, glow, reduced motion, the 768 px switch), the feature cards, and the role table at 320 px.
  - `seo`: static Open Graph, Twitter and canonical tags in the raw HTML, `og-image.png` (1200×630, under 300 KB), `robots.txt`, `sitemap.xml`, the manifest, no `noindex` on public pages, and `X-Robots-Tag` on `/app/*` (production build only).
- **`tests/app/landing-roles.test.ts`**: every cell of the landing page's role table is checked against `shared/permissions.ts`.

Screenshots go to `test-results/screenshots/` (git-ignored). Each axe result is attached to the test report.

## Things worth knowing

- **Use `preview:e2e`, not `preview`.** The API only accepts writes whose `Origin` equals `APP_ORIGIN` (`http://localhost:5173` in `.dev.vars`). On port 4173 every sign-in is correctly refused with 403.
- **No AI is called.** Plain `npm.cmd run dev` has no AI binding, so AI Studio answers with the rule-based template and says "Rule-based". The tests spend no Workers AI neurons. `npm.cmd run dev:ai` is the only mode that uses real AI.
- **Rate limits and test IPs.** The Worker rate-limits by `CF-Connecting-IP` (set by Cloudflare in production). Locally there is no Cloudflare, so `tests/e2e/fixtures.ts` gives every test its own fake IP; otherwise a few sign-ins in one minute would hit the limit.
- **Cleanup.** Tests create users and workspaces in the Neon dev branch. `tests/e2e/global-teardown.ts` deletes them afterwards: tracked demo users, every `e2e+…@example.test` account, and orphaned demo teammates (each demo workspace has three fictional ones). It refuses to run unless `DATABASE_URL` points at the dev endpoint that **you declare** as `E2E_DB_ENDPOINT=ep-...` in your ignored `.dev.vars` (the `ep-...` part of the Neon host name; an id, not a secret; the repository does not contain it). If the line is missing, or `DATABASE_URL` was changed to another database (for example a production string pasted by mistake), the cleanup is skipped with a message and the test data stays. The rule is in `scripts/lib/e2e-target.ts` and is tested in `tests/worker/e2e-teardown-guard.test.ts`.
- **First run after installing a dependency** can time out once: Vite re-optimises dependencies on the first page load and reloads the page. Run it again.
- **Layout shift** is measured on the production build only; `vite dev` injects some CSS late.
