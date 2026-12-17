# Security and privacy

WealthOS holds one person's finances. It never stores bank or provider logins,
never moves money and has no browser-side database access.

## Controls in place

| Area | What is done | Where |
|---|---|---|
| Sign-in | Supabase email and password via a server action; public sign-up disabled; optional email allowlist | `src/app/login/actions.ts`, `supabase/config.toml`, `ALLOWED_EMAILS` |
| Two-step verification | TOTP enrolment in Settings; once enrolled, password-only sessions are rejected by the app **and** by the database | `src/lib/session.ts`, `private.mfa_ok()` |
| Authorisation | Every page, action and route resolves the session on the server; no client-side Supabase client and no `NEXT_PUBLIC_` variables | `src/lib/session.ts` |
| Row-level security | Enabled and forced on all 17 tables; owner-only policies; child rows must belong to an owned account; audit log is append-only | `supabase/migrations/`, tested by `npm run test:db` |
| Input validation | Zod schemas for every write; table names allowlisted; ids checked as UUIDs | `src/lib/data/schema.ts`, `src/app/actions.ts` |
| Rate limiting | Sign-in, MFA, writes, AI, reports and cron | `src/lib/security/rate-limit.ts` |
| Content Security Policy | Per-request nonce for scripts and style elements, `strict-dynamic`, no `unsafe-eval` in production, `frame-ancestors 'none'` | `src/proxy.ts` |
| Other headers | HSTS, `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, restrictive permissions policy, `Cache-Control: private, no-store` | `next.config.ts` |
| Secrets | Server environment only; `.env*` ignored by git; `.env.example` holds names only | `src/lib/env.ts` |
| Audit log | Writes, exports, report downloads, consent changes, job runs, deletion | `audit_log` table |
| Export and deletion | Full JSON export; delete-everything needs the word DELETE typed | Settings, `public.delete_my_data()` |
| CSV and Excel safety | Formula-leading cells are escaped on export; workbooks contain no formulas | `src/lib/csv.ts`, `src/lib/reports/formats.ts` |
| Scheduled jobs | Bearer secret compared in constant time; unique claim per job and period | `src/app/api/cron/[job]/route.ts` |
| Offline cache | The service worker caches the offline page and icons only, never data | `public/sw.js` |
| Dependencies | `npm audit` in CI (fails on high severity) | `.github/workflows/wealthos.yml` |

## AI and your data

- Nothing is sent to an AI provider unless you tick the consent box in
  Settings, a provider key is set on the server, and the app is not in demo
  mode. Consent is timestamped and audited, and can be withdrawn.
- What is sent is a "fact pack": totals and ratios computed by the app for the
  areas you allow. No account numbers, no individual transactions.
- Your question is treated as untrusted text: control characters and anything
  resembling the prompt's delimiters are stripped, it is length-capped, and the
  system prompt tells the model to ignore instructions inside it.
- Agents have no tools. They cannot read more data, write anything, trade or
  transfer. The worst a successful prompt injection can do is produce
  misleading text about figures you can already see.
- Without consent or a key, the same screens show insights calculated locally.

## What these controls do not cover

- **Rate limiting is in memory, per server instance.** On serverless hosting
  each instance counts separately, so limits are looser than stated. Supabase's
  own auth rate limits still apply to sign-in. A shared store (e.g. Redis)
  would be needed for strict limits.
- **Inline style attributes are allowed** (`style-src-attr 'unsafe-inline'`)
  because the chart library positions elements with them. Scripts and style
  elements remain nonce-only.
- **Two-step verification is optional until you enrol.** The database enforces
  it only once a verified factor exists. Passkeys are not offered, because
  Supabase Auth does not provide them as a first-class factor.
- **The email allowlist is off when `ALLOWED_EMAILS` is empty.** With sign-ups
  disabled this still means only users you created can sign in.
- **Encryption at rest and in transit** is provided by Supabase and your host,
  not by application code. There is no additional field-level encryption.
- **Backups** are Supabase's. The "Backup check" job only proves a full export
  can be read. See DEPLOYMENT.md.
- **The cron route uses the service-role key**, which bypasses row-level
  security. It is used only there, and every query still filters by user id.
- **No dynamic security scan has been run.** A HawkScan run was attempted
  during development but had no API key or container runtime available.
- No penetration test or independent review has been done.

## Reporting a problem

This is a private project. If you find a weakness, fix it on a branch and add a
test that fails without the fix.
