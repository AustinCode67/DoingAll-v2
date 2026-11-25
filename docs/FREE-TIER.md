# Free-tier limits and budget

Status: **Phase 0 draft**. Limits were verified against the official docs on **2026-11-24**. Usage estimates, AI neuron budget and headroom are added in Phases 5 and 8.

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
| Workers Logs | 200,000 events/day. The pricing table says 3-day retention, but the Limits section of the same page says 7 days. **From 1 Dec 2026, Workers Logs moves to Cloudflare Observability pricing**. Free-plan details are not stated, so recheck before Phase 9. | [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) |
| Rate Limiting binding | `period` must be 10 or 60. Limits are approximate and apply per Cloudflare location. Requires Wrangler ≥ 4.36.0. **Free-plan availability is not stated in the docs**: verify in Phase 1/3. | [Rate limit binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) |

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
