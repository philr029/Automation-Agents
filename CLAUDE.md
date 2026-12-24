# Repository guide for AI coding sessions

This repository holds several unrelated projects:

- **`/` (root): Automation Agents** — a Python project. Its tests run from
  `.github/workflows/tests.yml`. Leave it alone unless the task is about it.
- **`leadflow/`: PR AI — Connect** (formerly Dynamics Automation Suite) — an internal lead automation, integration and workflow
  platform for Dynamics 365 (Next.js). It has its own `leadflow/CLAUDE.md`; read that and
  `leadflow/README.md` before working on it. Leave it alone unless the task is about it.
- **`sentinelpatch/`: SentinelPatch** — endpoint patch and vulnerability monitoring (Next.js, PostgreSQL, Go
  agent). It has its own `sentinelpatch/CLAUDE.md`; read that first. Leave it alone unless the task is about it.
- **`wealthos/`: PR AI — WealthOS** — a private personal wealth management app
  (Next.js). Everything below is about WealthOS.

Read `wealthos/README.md` first, then the skill in `.claude/skills/` that
matches the work: `wealthos-design`, `financial-calculations`, `uk-finance`,
`portfolio-analysis`, `security-review`, `database-architecture`,
`ai-financial-insights`, `automated-testing`, `accessibility`,
`cloud-deployment`, `documentation`.

## What WealthOS is

One person's private financial command centre. Not an employer tool, not a
public advice platform, not regulated advice. Brand: parent **PR AI**, product
**WealthOS**, full name **PR AI — WealthOS**.

## Architecture decisions (do not undo without the owner's agreement)

1. **Server-only data access.** No browser Supabase client and no
   `NEXT_PUBLIC_*` variables. Pages are server components; writes are server
   actions wrapped by `guarded()` in `src/app/actions.ts`.
2. **One `Store` interface, two implementations**: `SupabaseStore` (real) and
   `DemoStore` (in-memory synthetic). `appMode()` picks: `supabase`, `demo`
   (`WEALTHOS_DEMO_MODE=true`) or `unconfigured` (setup screen only).
3. **`src/lib/data/schema.ts` is the source of truth** for tables and
   validation. A column change means: schema, a new migration, both stores if
   needed, `src/lib/fields.ts`, tests.
4. **`src/lib/insights.ts` is the only place figures are assembled.** Screens,
   reports, jobs and AI fact packs all call it, so they cannot disagree.
5. **Calculation engines are pure** (`src/lib/finance`, `src/lib/uk`): no I/O,
   no hidden clock, seeded randomness, unit-tested.
6. **AI narrates; it never calculates or acts.** Fact packs are computed
   server-side, limited to agent scopes ∩ user-allowed scopes, and sent only
   with consent. Agents have no tools.
7. **Row-level security is enabled and forced on every table**, and the app
   also filters by user id. New tables get both, plus a case in
   `supabase/tests/rls.test.sql`.
8. **Per-request nonce CSP in `src/proxy.ts`**; all pages render dynamically.
   Do not add inline scripts or style elements, or enable caching features that
   need static rendering.
9. **Design tokens only** (`src/app/globals.css`); charts only through
   `src/components/charts`; forms through `EntityDialog`.
10. **Migrations are forward-only.** Never edit an applied migration.

## Standards

- TypeScript strict; no `any` without a reason in a comment.
- Money is rounded at boundaries with `src/lib/money.ts`; never format by hand.
- Plain British English in the interface. Label every projection, assumption
  and educational note (`Note kind=...`). Never imply a projection is certain.
- Every screen needs loading, empty and error states, and must work at 390px
  wide without sideways scrolling.
- Before saying work is done, run in `wealthos/`: `npm run lint`,
  `npm run typecheck`, `npm test`, `npm run test:db` (when the schema changed),
  `npm run build` and `npm run e2e`. Report what you ran and what you did not.
- Update `wealthos/docs/` in the same change as the behaviour it describes.

## Security rules (non-negotiable)

- Treat all financial data as highly confidential. Use only synthetic data in
  development, tests, screenshots, logs and commit messages.
- Never commit secrets, never expose keys to the browser, never store online
  banking or provider credentials, never scrape financial sites.
- Public registration stays disabled.
- No live integration unless a documented, authorised API exists; never
  present a stub as working.
- Never hardcode a tax threshold without its GOV.UK source, date and
  verification method in `src/lib/uk/tax-years.ts`.
- Agents must never trade, transfer money or make commitments.
- New server actions and routes need: session check, validation, rate limit
  and, for writes, an audit entry.
- Do not log financial values or personal details.

## Ask the owner first

- Creating or paying for any infrastructure (Supabase, hosting, AI keys).
- Connecting to any external financial data source.
- Anything irreversible: deleting data, dropping columns, force-pushing.
- Changing or redesigning brand assets. The files in `wealthos/public/brand/`
  are placeholders awaiting the official logo.

## Current state

See `wealthos/docs/LIMITATIONS.md`. In short: complete in demo mode and tested
there; schema tested on PostgreSQL; not yet connected to a live Supabase
project; UK figures search-verified only; AI providers untested with real keys.
