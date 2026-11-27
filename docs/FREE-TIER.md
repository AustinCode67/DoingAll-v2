# Free-tier limits and budget

Status: **Phase 9**. Limits were verified against the official docs on **2026-11-24** and the Workers limits, cron, rate-limit and Workers Logs pages were re-read on **2026-11-27** (changes are in the table below). The AI neuron budget was measured in Phase 5. The estimate for 50 visitors a day is near the end, with each number marked as **measured** or **assumed**, followed by what the first production deploy showed.

## Cloudflare Workers Free

| Limit | Value (2026-11-24) | Source |
|---|---|---|
| Requests | 100,000/day, reset at midnight UTC | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| CPU time per HTTP request | 10 ms | same |
| CPU time per Cron Trigger | 10 ms | same |
| Memory per isolate | 128 MB | same |
| Subrequests per invocation | 50 | same |
| Simultaneous outgoing connections | 6 | same |
| Cron Triggers per account | 5 | same |
| Workers per account | 100 | same |
| Worker size | 64 MiB uncompressed (there is no compressed limit) | same |
| Static asset files per version / max file size | 20,000 / 25 MiB | same |
| Static asset requests | Free and unlimited. Requests matched by `run_worker_first` (our `/api/*`) are billed as Worker requests and return 429 once the daily limit is used up. | [Static assets billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) |
| Workers Logs | **Until 30 Nov 2026:** 200,000 events/day, 3 days retention (the Limits section of the same page says 7). **From 1 Dec 2026 (automatic, re-read 2026-11-27):** Workers Logs uses Observability pricing. The Free plan gets **0.5 GB/day ingestion** and **7 days retention**. Extra ingestion is "not available" on Free: when the daily allowance is used up, Cloudflare stops ingesting new data until 00:00 UTC, and existing data stays queryable until it expires. Nothing is billed for Free, and nothing has to be done (no opt-in, upgrade or payment method is mentioned). **Not stated:** how `head_sampling_rate` interacts with the new model, and an explicit "never billed" sentence for Free. | [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/), [Observability pricing](https://developers.cloudflare.com/observability/pricing/) |
| Rate Limiting binding | `period` must be 10 or 60. Limits are approximate and apply per Cloudflare location. Requires Wrangler ≥ 4.36.0. **Free-plan availability is not stated in the docs**; it was verified in production on 2026-11-27 (see "What the first production deploy showed" below). | [Rate limit binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) |

## Workers AI (shared across the whole account)

| Item | Value | Source |
|---|---|---|
| Free allocation | 10,000 neurons/day, reset at 00:00 UTC (08:00 MYT). Further calls fail with an error; there is no overage on Free. | [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) |
| `@cf/meta/llama-3.2-3b-instruct` pricing | 4,625 neurons per M input tokens; 30,475 neurons per M output tokens | same |
| `@cf/meta/llama-3.2-3b-instruct` status | **Model page shows "Deprecated – 11/20/2026"**, and it is **absent from `wrangler ai models`** on this account (checked 2026-11-24). A replacement must be chosen in Phase 5. | [Model page](https://developers.cloudflare.com/workers-ai/models/llama-3.2-3b-instruct/) |
| Models needing a paid billing method | kimi-k2.6, kimi-k2.7-code, glm-5.2, glm-5.3, glm-5.3-flash, deepseek-v4-flash-0731, deepseek-v4.1-flash-1017, deepseek-v4-pro-0813, inkling-2-small (as listed on the pricing page). No 2026-07-28 changelog entry about this was found. | [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [Workers AI changelog](https://developers.cloudflare.com/workers-ai/changelog/) |

## Workers AI: measured cost per operation (Phase 5, 2026-11-25)

Measured with `npm.cmd run ai:eval` through the production code path (v1 prompts plus the JSON schema in the prompt, strict Zod validation, one retry on malformed output). Neurons = tokens × the published per-model rate. That's our estimate, not Cloudflare's metered figure; the dashboard is authoritative.

**`@cf/ibm-granite/granite-4.0-h-micro`** (1,542 / 10,158 neurons per M input / output tokens), 10 runs per operation:

| Operation | Schema pass (first try) | Avg input tokens | Avg output tokens | Avg neurons | Max neurons | Avg / p95 latency |
|---|---|---|---|---|---|---|
| suggest | 10/10 | 588 | 482 | 5.80 | 6.34 | 14.5 s / 16.9 s |
| refine | 10/10 | 618 | 299 | 3.99 | 4.04 | 9.7 s / 12.4 s |
| analyze | 10/10 | 647 | 542 | 6.51 | 11.30 | 17.1 s / 28.5 s |
| recommendations | 10/10 | 626 | 616 | 7.22 | 7.83 | 18.6 s / 21.3 s |
| **all 40** | **40/40, 0 retries** | | | **5.88 avg** | | **235.1 neurons total** |

**Decision (2026-11-26): granite is the model.** Its schema reliability was perfect, but refine and analyze quality was weak, so both were prompt-tuned once (additions only) and re-tested with **automatic** checks on 3 fixtures × 7 runs each (`npm.cmd run ai:eval` with `AI_EVAL_SUITE=tuning`, 226.3 neurons):

| Check | Fixture 1 | Fixture 2 | Fixture 3 | Total | Stop rule (≥ 17/21) |
|---|---|---|---|---|---|
| refine: new step at the requested position AND timing change applied | before kick-off, −20%: 0/7 | after interview, +3 days: 0/7 | first step, halve: 3/7 | **3/21** | **failed → refine is rule-based** |
| analyze: flags the step due before an earlier step | supplier (step 3): 1/7 | event (step 4): 6/7 | hiring (step 5): 3/7 | **10/21** | failed (analyze is a hybrid regardless) |

Resulting design, per operation:
- **suggest**: granite (≈5.8 neurons).
- **refine**: rules only, 0 neurons. The rules pass all 3 refine fixtures with the same automatic check.
- **analyze**: hybrid. Rule checks find the issues; granite writes only the summary and wording (≈2.4 neurons for one issue, measured through `dev:ai`).
- **recommendations**: granite (≈7.1 neurons), then code removes invented deadlines and filler about healthy metrics.

One real call per operation through `npm.cmd run dev:ai` cost 15.87 neurons (suggest 6.39 + analyze 2.37 + recommendations 7.10; refine 0). The pilot runs (1 per operation) also measured `gemma-4-26b-a4b-it` at **91–126 neurons per call** (20× granite), 75–92 s, with 2 of 4 operations failing after hitting the 2,000-token output limit.

### Daily budgets (neurons, retries included)

| Budget (wrangler.jsonc var) | Neurons/day | ≈ granite requests at 5.9 avg |
|---|---|---|
| Global, all users (`AI_DAILY_GLOBAL_NEURONS`) | 5,000 (50% of the account's free 10,000) | ~850 |
| Per signed-in user (`AI_DAILY_USER_NEURONS`) | 300 | ~50 |
| Per demo user (`AI_DAILY_DEMO_NEURONS`) | 150 | ~25 |

How it is enforced (`worker/ai/service.ts`): before each call, a **worst case** is reserved in `ai_usage.neurons` for this request: both attempts, input estimated at 1 token per 3 characters, and the full output limit (2,200 / 3,200 / 2,000 / 1,800 tokens). With granite that's roughly 40–70 neurons per request. A call only starts if that worst case fits both the user's and the global budget, so concurrent requests cannot overspend. After the call the reservation is replaced by the estimated actual cost. A timeout (cost unknown) keeps the full reservation. When a budget is used up, the request gets the deterministic template ("AI is back after 08:00 Malaysia time").

Headroom: the global budget leaves **5,000 neurons/day** for anything else on the account. Even if every user hit the global budget with granite's worst case, the app cannot exceed 5,000 + one in-flight worst case (~70).

## Neon Free

| Limit | Value | Source |
|---|---|---|
| Compute | 100 CU-hours per project per month; autoscaling up to 2 CU | [Neon plans](https://neon.com/docs/introduction/plans) |
| Storage | 1 GB per project (20 GB across the account) | same |
| Egress | 5 GB per project per month | same |
| Projects / branches | 100 projects; 10 branches per project (root branch included) | [Neon pricing](https://neon.com/pricing), [Neon plans](https://neon.com/docs/introduction/plans) |
| When compute or egress runs out | Compute is suspended until the next billing period (connections fail with SQLSTATE 53000); data is kept | [Neon plans](https://neon.com/docs/introduction/plans) |
| Scale to zero | After 5 minutes idle; **fixed on Free**; wakes "within a few hundred milliseconds" | [Scale to zero](https://neon.com/docs/introduction/scale-to-zero) |
| Region | AWS Asia Pacific (Singapore) `aws-ap-southeast-1` is available | [Regions](https://neon.com/docs/introduction/regions) |
| Postgres versions | 14–19 supported; **18 is the default**, 17 is available | [Compatibility](https://neon.com/docs/reference/compatibility) |
| pgcrypto | Supported | [pgcrypto](https://neon.com/docs/extensions/pgcrypto) |
| Serverless driver | Since v1.0.0, `sql(text, params)` throws; use `sql.query(text, params)` and `sql.transaction([...])`. Requires Node ≥ 19. | [Serverless driver](https://neon.com/docs/serverless/serverless-driver) |
| Pooled connection | `-pooler` hostname, recommended for serverless functions | [Connection pooling](https://neon.com/docs/connect/connection-pooling) |

## Usage estimate: 50 visitors a day (Phase 8, 2026-11-27)

"Measured" means I ran it locally on 2026-11-27. "Assumed" means it is a stated assumption, to be replaced by real numbers in Phase 9. **Nothing here is measured on the deployed site.**

### Workers requests (limit: 100,000/day)

- **Measured:** one visit that starts the demo, opens all nine workspace screens once and logs out makes **16** `/api` requests (1 warm-up on the landing page, 1 demo start, 13 for the screens, 1 logout; counted with Playwright against `vite dev`).
- Static files (HTML, JS, CSS, images) are free and unlimited, so only `/api/*` counts.
- **Assumed:** a busier visitor who also edits things makes about 3× that, so 50 requests.
- **50 visitors × 50 = 2,500 requests/day**, plus 4 cron runs. That is **2.5% of the daily limit** (40× headroom). Breakeven is about 2,000 such visitors a day.
- The rate limits (120 requests a minute per user) cap what a single visitor can do.

### Worker CPU (limit: 10 ms per request)

The design keeps CPU low: bcrypt runs inside Postgres, lists are paginated, multi-row writes are single SQL statements, and the Worker bundle is 120 KB gzip.

**Measured on the deployed Worker** (Cloudflare dashboard, last 24 hours, read 2026-11-28; 90 invocations, 0 errors): **P50 1.41 ms, P90 2.85 ms, P99 4.01 ms**, with a **short peak near 9 ms** on the P999 chart whose cause is not identified. The limit is 10 ms, and a request that exceeds it fails. These are whole-Worker percentiles, not per route, from a small sample that was mostly our own test traffic, so the peak is the number to watch. **WATCH ITEM:** re-check after a few days of normal use; see `DEPLOYMENT.md` open item 2 for what to do if the peak repeats.

### Neon compute (limit: 100 CU-hours a month)

- **Assumed:** the smallest Free compute is 0.25 CU (the figure the original plan used), and Neon suspends it after 5 idle minutes. Each visit keeps it awake for about 10 minutes (about 5 minutes of use plus the 5-minute idle timer).
- **Worst case, no two visitors overlapping:** 50 visits × 10 min × 30 days = 250 h awake × 0.25 CU = **62.5 CU-hours/month**.
- **Cron:** the 6-hourly cleanup wakes the database, so 4 wake-ups a day × 5 min ≈ 20 min/day ≈ **2.5 CU-hours/month**.
- **Total, worst case: about 65 CU-hours a month (65% of the limit).** Real use should be lower because overlapping visits share one awake period. The worst case reaches 100 CU-hours at about **78 non-overlapping visitors a day**.
- Visitors who only open the landing page also wake the database through the pre-warm call, so they count as visits in this estimate.
- If the limit is reached, Neon suspends compute until the next period and the API answers its friendly 503; data is kept.

### Neon storage (limit: 1 GB)

- **Measured:** one demo workspace (4 users, 12 customers, 25 tasks, 3 workflows with 12 steps, 2 runs, 10 run tasks) takes **48.6 KB** including indexes, from 100 `start_demo()` calls on PGlite (Postgres 18.7). That is the growth per demo, averaged over 100.
- The demo cap is 300 live demos, so demos can use at most about **14.6 MB (1.4%)**. Expired demos are deleted every 6 hours.
- Registered workspaces are capped (1,000 customers, 2,000 tasks, 100 workflows per workspace; 20 workspaces per user).

### Neon egress (limit: 5 GB a month)

**Assumed** under 100 KB of JSON per visit, so 50 visitors × 30 days ≈ 150 MB, about 3% of the limit.

### Workers AI (account limit: 10,000 neurons/day)

- **Measured in Phase 5:** about 5.9 neurons per AI call (granite).
- **Assumed:** a visitor makes 1–2 AI calls, so 50 visitors ≈ 300–700 neurons a day.
- **Hard ceilings:** 150 neurons per demo user and 5,000 neurons a day for the whole app (50% of the allowance). After that, users see the rule-based template, never an error. The app cannot take more than 5,000 neurons plus one request in flight (about 70), whatever the traffic.

### Workers Logs

With `head_sampling_rate: 0.1` and about 2,500 requests a day, expect roughly 250 events a day. Before 1 Dec 2026 that is against 200,000 events/day; from 1 Dec it is against 0.5 GB/day of ingestion (see the table above). Even at a generous 2 KB per event, 250 events is about 0.5 MB, roughly 0.1% of 0.5 GB. **The per-event size is an assumption**; the real figure is in the Cloudflare dashboard once there is traffic.

### Summary

| Limit | Estimated use at 50 visitors/day | Headroom |
|---|---|---|
| Worker requests | 2,500/day of 100,000 | 40× |
| Neon compute (worst case) | about 65 of 100 CU-hours/month | 1.5× |
| Neon storage | at most about 15 MB of 1 GB | 65× |
| Neon egress | about 150 MB of 5 GB | 33× |
| Workers AI | at most 5,000 of 10,000 neurons/day (hard-capped) | 2× |

**Neon compute is the tightest limit**, so it is the one to watch in Phase 9. There are no keep-alive pings by design.

## What the first production deploy showed (Phase 9, 2026-11-27)

Everything below was **measured** against `https://doingall.austinyap0321.workers.dev` unless it says otherwise.

| Question left open earlier | Answer |
|---|---|
| Is the **Rate Limiting binding** available on Workers Free? (the docs never say) | **Yes.** The deploy accepted all four limiters, and the AUTH limiter blocks: 3 of 14 bad logins from one IP got `429` (Cloudflare calls the limits approximate, so not exactly 4). |
| Is there a free **Cron Trigger** slot? | **Yes.** `17 */6 * * *` registered on the first deploy. How many slots the account has left was not checked (5 per account on Free). |
| Does **Workers AI** work on Free with the chosen model? | **Yes.** One production call to suggest-workflow answered `source=ai` with 7 steps in 14.0 s. |
| Worker size and startup | Bundle 432.5 KB (120.4 KB gzip). Total upload 422.39 KiB (116.75 KiB gzip). Worker startup 29 ms (limit 1 s). |
| Cost of waking Neon | Cold sign-in without pre-warm: median **1,031 ms** (1,018 to 1,354). Warm: median **142 ms** (128 to 177). So a cold database adds about 0.9 s, which the pre-warm call hides: with pre-warm, median **238 ms** (212 to 440). |
| **CPU time per request** (limit 10 ms) | **Measured in the dashboard (last 24 h, read 2026-11-28; 90 invocations, 0 errors): P50 1.41 ms, P90 2.85 ms, P99 4.01 ms, with a short peak near 9 ms on the P999 chart (cause not identified).** Typical requests use under a third of the limit, but the peak leaves about 1 ms of margin. **WATCH ITEM**: whole-Worker percentiles from a small sample of mostly our own test traffic; see `DEPLOYMENT.md` open item 2 for the re-check plan. |

### Lighthouse mobile on the live landing page (2026-11-27, before the hero performance fix)

| Run | Performance | Accessibility | Best Practices | SEO | LCP | CLS | TBT |
|---|---|---|---|---|---|---|---|
| 1 | 79 | 100 | 100 | 100 | 0.8 s | 0 | 730 ms |
| 2 (better) | **87** | **100** | **100** | **100** | 1.1 s | 0 | 330 ms |

My targets: Performance 90 or more, Accessibility 95 or more, Best Practices 95 or more, SEO 100. **Performance missed (87).** The cause was the hero animations: with reduced motion forced, two extra runs scored 92 and 95 and Rendering time fell from about 1.3 s to about 55 ms. A fix (animations on transform and opacity only) was deployed afterwards as version `78ec0342…`. It removed the rendering cost (about 1.3 s to about 70 ms) but **did not raise the score**: live runs scored 86 and 85, still below 90, because about 500 ms of Total Blocking Time comes from laying out the whole page at once. Details and the next idea are in `DEPLOYMENT.md`.
