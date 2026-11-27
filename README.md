# DoingAll

**AI-assisted business management for small teams: customers, tasks, team roles and repeatable workflows in one workspace.**
Built by Austin, a Software Engineering student at Sunway University, as a full-stack portfolio project. It runs entirely on free tiers.

**Live: https://doingall.austinyap0321.workers.dev** (no sign-up needed, see below)

![The DoingAll landing page: the headline "Plan work in minutes" beside a four-step workflow diagram](public/og-image.png)

![The DoingAll task board with To do, In progress and Done columns](src/features/landing/assets/product-board-desktop.webp)

## Try it in 10 seconds

1. Open https://doingall.austinyap0321.workers.dev
2. Press **Try the live demo**.

You land in your own private demo workspace: no account, no e-mail. It is filled with **fictional data** (a made-up company, "Brightfern Studio", with customers, tasks, workflows and teammates), and everything resets automatically within 24 hours. There is a **Reset demo** button in the banner. If many people try it at once (the cap is 300 live demos), you get a friendly "try again in a few minutes" message instead of an error.

Prefer your own account? **Create your workspace** on the landing page.

## What it does

- **Dashboard:** open tasks, overdue, done this week, leads, active customers, running workflows, a task-status chart and recent activity.
- **Customers:** server-side search, status filter and pagination; create, edit and delete with confirmation (Lead, Active, Inactive).
- **Tasks:** list view and board view (To do, In progress, Done). Status changes use a labelled select, so everything works with a keyboard and a screen reader. Priority, due date, assignee, and filters for overdue, mine and priority.
- **Workflows:** a builder for 1 to 20 ordered steps, Draft then Active, then **launch**: one task per step, created in a single atomic database statement and protected by an `Idempotency-Key` so a double click cannot launch twice.
- **Workflow runs:** progress computed from the linked task statuses. No polling: it refreshes when you return to the tab and after changes.
- **AI Studio:** four operations (suggest a workflow from a goal, refine one from an instruction, analyse one for problems, business recommendations from your numbers). The AI only ever returns a **draft that you review, edit and save yourself**. Every answer is labelled **AI-generated** or **Rule-based**, and a rule-based fallback keeps the demo working when the AI is unavailable or over its daily budget.
- **Team:** Owner, Admin and Member roles, role changes, removal, and invitations by a **copyable link** (shown once; only its SHA-256 hash is stored; the signed-in e-mail must match).
- **Reports and settings:** a business summary and the workspace profile.

## Tech stack

| Area | What |
|---|---|
| Frontend | React 19, TypeScript, Vite, React Router, TanStack Query, plain CSS Modules with one `tokens.css`, `lucide-react` icons. No UI kit, no CSS framework, no chart library. |
| Backend | Hono and Zod on **Cloudflare Workers** (one Worker serves the app and the API) |
| Database | **Neon Postgres** over the serverless HTTP driver; passwords hashed with bcrypt **inside Postgres** (`pgcrypto`) |
| AI | **Cloudflare Workers AI** (`@cf/ibm-granite/granite-4.0-h-micro`) with strict output validation and a deterministic rule-based fallback |
| Testing | Vitest on a real Postgres engine (PGlite), Playwright, axe-core, Lighthouse |

Exact versions are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Architecture in short

One Cloudflare Worker named `doingall` does everything:

- The React app is served by **Workers Static Assets**, which is free and uses no Worker CPU.
- Every `/api/*` request runs the **Hono** API in the same Worker (one origin, so no CORS).
- The API talks to **Neon Postgres** over HTTP, uses the **Workers AI** binding for drafts, and uses the **Workers Rate Limiting** binding against abuse.
- A **Cron Trigger** every 6 hours deletes expired demo workspaces and sessions.

The Worker may only use 10 ms of CPU per request on the free plan, so heavy work is done in SQL: bcrypt runs in Postgres, the demo workspace is created by one SQL function, and workflow launch is one atomic statement. To hide the database's wake-up time, the landing and login pages send a harmless `GET /api/warm` while the visitor is still typing (there are no keep-alive pings).

Diagram, request path and the reasons behind each decision: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## Honest results

Everything here was measured; the places where it falls short are said plainly. Details and dates are in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) and [docs/FREE-TIER.md](docs/FREE-TIER.md).

**Tests (local, 2026-11-28)**
- **327** unit and API tests (Vitest) pass. They call the real API against an in-memory Postgres 18, and check every route for every role (success, validation, 401, 404 for non-members, 403 for the wrong role).
- **165** end-to-end tests (Playwright) pass; **3** are skipped on the dev server because they only apply to a production build (layout shift and one static header). The suite includes a full demo journey, a registered-user journey, axe accessibility checks on every public page and all 14 workspace screens (zero serious or critical findings required), and layout checks at five widths.
- `npm run check` (typecheck, lint, tests, build and the bundle budget) passes. Landing JavaScript is **106.5 KB gzip** (budget 120 KB).

**Live site, production checks**
- Smoke test against production: **12 of 12** checks passed, twice (health, database, Open Graph tags, security headers, demo start, creating a customer, one real AI call, logout, JSON 404, and the rate limiter really blocking).
- **Lighthouse, mobile (live, 2026-11-27):** Performance **86**, Accessibility **100**, Best Practices **100**, SEO **100**. The Performance score is **below the 90 target I set**. I fixed the hero animations (their rendering cost dropped from about 1.3 s to about 70 ms), and my analysis suggests what is left is laying out the whole landing page at once. A `content-visibility` change is the next idea, not done yet.
- **Sign-in time** from my machine, median of 3 runs: **142 ms** with the database awake, **238 ms** when it was idle but the page had pre-warmed it, **1,031 ms** when it was idle and not pre-warmed (that is Neon's wake-up time).
- **Worker CPU** (Cloudflare dashboard, last 24 hours, 90 invocations, 0 errors): P50 **1.41 ms**, P90 **2.85 ms**, P99 **4.01 ms**, with one short peak near **9 ms** against the 10 ms limit. The sample is small and very likely mostly my own test traffic, and the cause of the peak is not identified, so it is a **watch item** with a plan in the docs.

**Free-tier budget** (limits from the official docs; the usage figures are **estimates** for 50 visitors a day, not measurements)

| Limit (free plan) | Estimated use |
|---|---|
| Workers: 100,000 requests/day | about 2,500 |
| Neon: 100 compute-hours/month | at most about 65 (worst case, and the tightest limit) |
| Neon: 1 GB storage | at most about 15 MB (a demo workspace measured 48.6 KB) |
| Workers AI: 10,000 neurons/day | capped at 5,000 by the app; one AI call measured about 5.9 neurons |

Everything runs for RM0 on free plans, with no keep-alive pings.

## Security summary

- Passwords: bcrypt in Postgres, at least 10 characters and at most 72 bytes (longer ones are rejected, never truncated); login does the same work for unknown e-mails, so it does not reveal which accounts exist.
- Sessions: random 32-byte tokens, only their SHA-256 stored; `HttpOnly`, `Secure`, `SameSite=Lax`, `__Host-` cookie in production; 7 days idle, 30 days absolute (24 hours for demos).
- CSRF: an exact `Origin` check plus JSON-only bodies plus `SameSite`, instead of a token.
- Every workspace route checks membership and role on the server, and every query also filters by workspace (another workspace's ids return 404).
- Strict Content-Security-Policy and other security headers; no inline scripts, no external fonts or scripts.
- Rate limits on sign-in, demo start, the API and AI; daily AI budgets per user and in total; the AI never writes data.
- A deploy guard refuses to upload any secret file or value, or to deploy under the wrong Worker name.
- `npm audit`: 0 vulnerabilities at the last check (Phase 8).

Full write-up, including the risks I accepted: **[docs/SECURITY.md](docs/SECURITY.md)**.

## Run it locally

You need Node 22.12 or newer and a free [Neon](https://neon.com) account. In PowerShell use `npm.cmd` and `npx.cmd`; on macOS or Linux plain `npm` and `npx` work.

```powershell
git clone https://github.com/AustinCode67/DoingAll-v2.git
cd DoingAll-v2
npm.cmd ci
Copy-Item .dev.vars.example .dev.vars
```

1. In Neon, create a project (Postgres 18, free plan) and a branch for development. Copy the **pooled** connection string of that branch into `DATABASE_URL=` in `.dev.vars`. This file is ignored by git; never commit it.
2. Create the tables and check them:
   ```powershell
   npm.cmd run db:migrate
   npm.cmd run db:check
   ```
3. Start the app at http://localhost:5173:
   ```powershell
   npm.cmd run dev
   ```
   Locally the AI answers with the rule-based fallback. `npm.cmd run dev:ai` uses the real Workers AI binding instead (needs `npx.cmd wrangler login` and spends neurons).

Tests and checks:

```powershell
npm.cmd test              # unit and API tests, no database needed
npm.cmd run check         # typecheck, lint, tests, build, bundle budget
npm.cmd run test:e2e      # browser tests, need the Neon dev branch
```

`test:e2e` creates test users and deletes them afterwards. As a safety guard against touching the wrong database it only deletes when `DATABASE_URL` points at the endpoint you declare in `.dev.vars` as `E2E_DB_ENDPOINT=ep-...` (your dev branch's endpoint id, the `ep-...` part of the host name; add that line next to `DATABASE_URL`). Without it the cleanup is skipped and the test data stays. See [docs/TESTING.md](docs/TESTING.md).

Deploying your own copy to Cloudflare is described in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). The Worker name and the production URL are written in a few places (listed there), so change them together.

## Project layout

| Folder | What it holds |
|---|---|
| `src/` | The React app (landing, auth, demo and workspace screens, UI components, design tokens) |
| `worker/` | The Hono API (routes, middleware, auth, AI, database layer) |
| `shared/` | Zod schemas, API types and the permission matrix, used by both sides |
| `db/migrations/` | Forward-only SQL migrations |
| `scripts/` | Migration and check tools, the deploy guard, the smoke test, the login-timing script |
| `tests/` | API tests on PGlite, unit tests, Playwright end-to-end tests |
| `docs/` | Architecture, security, permissions, API, free-tier budget, testing, deployment |

## Known limits

- Lighthouse Performance is 86, below my target of 90 (see above).
- The Worker CPU peak near 9 ms is unexplained and is being watched.
- E-mail addresses are not verified (no mail service); invitations rely on a secret link and a matching e-mail.
- The rate limits are approximate by design (Cloudflare's wording), and one location counts separately from another.
- The demo data is fictional and is deleted automatically.
- Real-phone check: on 2026-11-28 I clicked through the live site on a real phone (landing page, demo entry, creating a customer and a task, changing task status, one AI draft, menu navigation) and found no problems. Not yet checked: Safari and Firefox on a real device.

## License

[MIT](LICENSE). Copyright (c) 2026 Austin.

More of my work: https://austin-zachary-portfolio-v2.netlify.app
