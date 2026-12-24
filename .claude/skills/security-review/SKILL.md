---
name: security-review
description: Security checklist for WealthOS covering secrets, sessions and MFA, server actions, data scoping and RLS, CSP, CSV export, cron routes, AI data sharing and dependencies. Use before merging any change that touches auth, server actions, route handlers, the Store, migrations, src/proxy.ts, exports, scheduled jobs or AI calls, and whenever asked to review the app's security.
---

# Security review

## Purpose

WealthOS holds one person's complete financial picture. This checklist confirms that a change
keeps that data private to its owner, keeps secrets on the server, and leaves no path for an
agent or attacker to act on the user's money.

## When to use

- Before merging changes to `src/app/actions.ts`, `src/app/login/actions.ts`, any route handler
  under `src/app/api`, `src/lib/session.ts`, `src/lib/env.ts`, `src/proxy.ts`,
  `src/lib/data/*`, `src/lib/supabase/server.ts`, `src/lib/csv.ts`, `src/lib/ai`,
  `src/lib/jobs`, `src/lib/reports` or `supabase/migrations`.
- When adding a dependency, an environment variable, an export or an import format.
- On request for a security review or before a deployment.

## Workflow

Work through every item. Record each as pass, fail or not applicable, with the file checked.

1. Secrets: no key, token or password in source, tests, docs, seed data or logs. Environment
   access goes through `src/lib/env.ts` (which imports `server-only`). No variable starts with
   `NEXT_PUBLIC_`. `.env*` stays ignored except `.env.example`, which holds names only.
2. No browser Supabase client: only `createUserClient` and `createServiceClient` in
   `src/lib/supabase/server.ts` create clients. No `"use client"` file imports
   `@supabase/*`, `src/lib/env.ts`, a Store or `src/lib/session.ts`.
3. Service-role key: `createServiceClient` is used only by scheduled jobs, and only wrapped in
   `SupabaseStore` with an explicit user id.
4. Session: every page calls `requireContext`, every action and route handler calls
   `requireContextOrThrow` (or `getContext`). Nothing relies on the proxy redirect alone; the
   proxy matcher excludes `/api`, so route handlers must check for themselves.
5. Allowlist and MFA in `getContext`: when `ALLOWED_EMAILS` is set, other emails get no
   context; when a second factor is enrolled, the session must be `aal2`. The same `aal2` rule
   is enforced in the database by `private.mfa_ok()` in every policy.
6. Server actions: every mutation in `src/app/actions.ts` runs inside `guarded()` (session,
   then `limit("mutation", userId)`, then the work, with a generic error on failure). Input is
   validated with zod (`TABLES[table].safeParse`, `settingsSchema.partial()`), table names are
   checked against `USER_WRITABLE`, ids with `z.string().uuid()`. The only actions outside
   `guarded()` are `setTheme` (a cookie, no data) and the sign-in actions, which apply
   `limit("login", …)` by IP and email.
7. Data scoping: application code reaches data only through the `Store` interface.
   `SupabaseStore` adds `.eq("user_id", this.userId)` to every query and sets `user_id` on
   insert, in addition to RLS. New Store methods must do both.
8. Migrations: each table has RLS enabled and forced, `anon` revoked, owner policies, and a
   restrictive parent-ownership policy if it references another table (see
   database-architecture). `audit_log` has no update or delete policy: it is append-only.
9. CSP: `src/proxy.ts` sets a per-request nonce policy (`script-src 'self' 'nonce-…'
   'strict-dynamic'`, `connect-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`).
   No inline scripts without the nonce, no third-party script, font or image origins,
   `'unsafe-eval'` in development only.
10. CSV: every exported cell goes through `csvCell` / `toCsv`, which prefixes cells starting
    with `=`, `+`, `-`, `@`, tab or carriage return. Imports keep the 2 MB and 2,000-row limits
    and validate each row.
11. Sign-up: there is no sign-up route or action, and public sign-ups are disabled in the
    Supabase project. Sign-in failures return one generic message.
12. Cron: `/api/cron/[job]` rejects requests without the `CRON_SECRET` bearer value using a
    constant-time comparison, fails closed when the secret is unset, applies `limit("cron", …)`,
    and relies on the `job_runs` unique constraint to block duplicate runs.
13. AI: no provider call unless `settings.ai_consent` is true (with `ai_consent_at` recorded and
    audited) and a key is configured. Only data in `settings.ai_scopes` is sent, as a computed
    fact pack, not raw tables. Calls are limited with `limit("ai", userId)`.
14. Prompt injection: user-entered text (names, notes, descriptions, chat messages, CSV
    content) is passed to models as delimited data and never as instructions. Model output is
    rendered as text, never as HTML, and never triggers a write on its own.
15. Agents have no tools that move money, place trades, change settings, send messages or
    browse. They receive facts and return text.
16. Data: development, tests, screenshots and fixtures use synthetic data only (`DemoStore`,
    `seed.ts`). `WEALTHOS_DEMO_MODE` is never set where Supabase is configured.
17. Erasure and export: `delete_my_data()` covers every table; `deleteAllData` requires the
    typed confirmation.
18. Errors and logs: no stack trace, SQL error, email address, balance or token is returned to
    the browser or written to logs.
19. Run `npm audit` in `wealthos`. Fix high and critical findings or record why they do not
    apply. Review any new dependency's maintenance and install scripts.

## Constraints

- Report findings; do not weaken a control to make a feature work. If a control blocks the
  task, stop and ask the user.
- Never paste a real secret, session cookie or personal financial record into code, tests,
  docs, prompts or chat.
- Never add `'unsafe-inline'` to `script-src`, a wildcard origin to the CSP, or a
  `NEXT_PUBLIC_` variable holding a key.
- Never test against production data or a production Supabase project.
- Known limitation to state in every review: the rate limiter in
  `src/lib/security/rate-limit.ts` is in memory per server instance. On serverless hosts the
  effective limit is limit × instances and resets on cold start. It is not a hard guarantee.
- Known limitation: MFA is enforced only once the user has enrolled a factor; an empty
  `ALLOWED_EMAILS` admits any existing Supabase user.

## Validation

- Every workflow item has a recorded result with the evidence (file and line, or command).
- `grep -rn "NEXT_PUBLIC_" wealthos/src wealthos/.env.example` returns nothing.
- `grep -rln "@supabase" wealthos/src` lists only `src/proxy.ts`, `src/lib/supabase/server.ts`,
  `src/lib/data/supabase-store.ts` (type import) and server-only files.
- Unit tests for `csvCell` and for `hit` / `limit` in the rate limiter exist and pass
  (`npm test`); add the missing ones before signing off.
- `npm audit` output is attached or summarised.
- New findings and accepted risks are written into `wealthos/docs/SECURITY.md`.
