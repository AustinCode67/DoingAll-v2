# Deployment

Status: **checklist only**. Nothing has been deployed. Phase 9 runs only after Austin types `approved: deploy`.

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

Version IDs and the rollback command are recorded here after the first deploy.
