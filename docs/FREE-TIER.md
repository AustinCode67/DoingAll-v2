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
