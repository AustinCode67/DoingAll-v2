# Changelog

## Phase 1: scaffold and tooling (2026-11-25)
- Vite 8 + React 19 + TypeScript 7 app with `@cloudflare/vite-plugin`; Hono Worker exposing only `GET /api/health`.
- Standard JSON error format, JSON 404 for unknown `/api/*`, API security headers, request IDs.
- `public/_headers` with strict CSP, HSTS, frame/permissions policies and immutable `/assets/*` caching.
- Split tsconfigs (app / worker / node), oxlint, Vitest, Playwright, GitHub Actions CI (no secrets, no deploy).
- `wrangler.jsonc` with AI binding, 4 rate limiters, cron trigger, sampled observability; `AI_MODEL` placeholder `template-only`.

## Phase 0: setup (2026-11-24)
- Repository, build brief, standing rules and verified free-tier limits.
