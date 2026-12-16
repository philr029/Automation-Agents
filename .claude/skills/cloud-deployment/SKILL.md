---
name: cloud-deployment
description: Deployment runbook for WealthOS on Vercel and Supabase - environment variables, migrations, disabled sign-ups, scheduled jobs through /api/cron/[job], health check, rollback and backups. Use when preparing, performing or reviewing a deployment, configuring environments or cron schedules, or planning a rollback or restore.
---

# Cloud deployment

## Purpose

Deploy WealthOS to Vercel with a Supabase database safely and repeatably, without leaking a
secret, losing data, or spending the user's money without their agreement.

## When to use

- Preparing a first deployment or a new environment.
- Shipping a change that includes a migration, a new environment variable or a new job.
- Setting up or changing scheduled jobs.
- Rolling back a release, restoring data, or checking production health.
- Updating `wealthos/docs/DEPLOYMENT.md`.

## Workflow

1. Ask the user before anything that costs money or cannot be undone: creating a Supabase or
   Vercel project, choosing a paid plan or add-on, attaching a domain, running a migration
   against production, deleting data or a project. Wait for an explicit yes.
2. Run the pre-deploy checks from `wealthos`: `npm run typecheck`, `npm run lint`, `npm test`,
   `npm run e2e -- --trace off`, `npm run build`. Do not deploy on a failure.
3. Supabase project:
   - Disable public sign-ups in Authentication settings. Create the user(s) by invitation or
     from the dashboard.
   - Apply every file in `wealthos/supabase/migrations` in order, on a branch or staging
     project first, then production. Migrations go before the app deployment that needs them.
   - Confirm RLS is enabled and forced on every table after applying.
4. Set environment variables in the Vercel project (Production and Preview separately), using
   the names in `wealthos/.env.example`, which mirror `src/lib/env.ts`:
   - Required: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`.
   - Required for scheduled jobs: `SUPABASE_SECRET_KEY`, `CRON_SECRET` (long random value).
   - Recommended: `ALLOWED_EMAILS` (comma-separated; empty admits any existing Supabase
     user).
   - Optional AI: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_MODEL`,
     `OPENAI_MODEL`, `GEMINI_MODEL`.
   - Optional: `NOTIFY_WEBHOOK_URL`.
   - Never in production: `WEALTHOS_DEMO_MODE`.
5. Set the Vercel root directory to `wealthos`. Read the deployment guide in
   `wealthos/node_modules/next/dist/docs/` for the installed Next.js version before changing
   build settings or `next.config.ts`.
6. Scheduled jobs call `GET` or `POST /api/cron/[job]` with `Authorization: Bearer
   <CRON_SECRET>`. Schedule them with Vercel Cron (which sends that header when `CRON_SECRET`
   is set) or a GitHub Actions `schedule` workflow that reads the secret from repository
   secrets. Check plan limits on cron frequency before choosing.
7. Deploy to a preview first. Check `/api/health`, sign in, enrol two-step verification, and
   load each main page.
8. Promote to production. Check `/api/health` again, trigger one job manually and confirm a
   single `job_runs` row for that period, and confirm response headers include the
   Content-Security-Policy from `src/proxy.ts`.
9. Record the deployment in `wealthos/docs/DEPLOYMENT.md`: date, commit, migrations applied,
   variables added, checks performed and anything not checked.
10. Rollback: promote the previous Vercel deployment. For the database, write a new
    forward-fix migration; keep schema changes backward-compatible (add before remove) so
    the previous app version still runs.
11. Backups: rely on Supabase backups for the plan in use (state the plan's retention in the
    docs) and take an in-app export before any risky change. Test a restore into a separate
    project before depending on it.

## Constraints

- Ask the user before provisioning paid infrastructure or doing anything irreversible. Never
  assume consent from an earlier, different request.
- Never commit secrets. `.env*` is ignored except `.env.example`, which contains names and
  placeholders only. Never print a secret in logs, chat, docs or CI output.
- No `NEXT_PUBLIC_` variable for any key. The browser talks only to the app's own origin.
- `SUPABASE_SECRET_KEY` bypasses RLS. Set it only where jobs run; never expose it to preview
  deployments of untrusted branches.
- Never edit, reorder or delete a migration that has been applied. Never run ad hoc SQL
  against production in place of a migration.
- Cron routes must reject requests without the correct `CRON_SECRET` and fail closed when it
  is unset. Never make a cron route public or put the secret in a URL.
- Jobs are idempotent per period: the `job_runs` unique constraint blocks duplicates. Do not
  remove it to "fix" a retry.
- `/api/health` returns status only: no secrets, no user data, no stack traces.
- Demo mode serves synthetic data in memory per instance; never present a demo deployment as
  a production one, and never enable it alongside Supabase.
- The in-memory rate limiter is per instance; note this in the deployment record. Adding a
  shared store is new infrastructure and needs the user's approval.
- Do not describe a deployment, cron schedule, backup or restore as working unless it was
  actually run and observed.
- Do not change DNS, billing, team membership or auth providers without being asked.

## Validation

- All pre-deploy commands exit 0 on the commit being deployed.
- Supabase: sign-ups disabled; migration list matches `wealthos/supabase/migrations`; RLS
  enabled and forced on every table.
- Vercel: every variable named in `.env.example` is either set or deliberately omitted, and
  `WEALTHOS_DEMO_MODE` is absent in production.
- `/api/health` returns success on preview and production.
- An unauthenticated request to a page redirects to `/login`; a cron request without the
  secret is rejected; one with it succeeds once per period.
- A sign-in with an email outside `ALLOWED_EMAILS` fails with the generic message.
- The previous deployment is identified and can be promoted; the rollback steps are written
  down.
- A recent backup exists and an in-app export was downloaded.
- `wealthos/docs/DEPLOYMENT.md` is updated and no secret appears in the repository diff.
