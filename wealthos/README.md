# PR AI — WealthOS

*Your money. Your future. Your intelligence.*

A private, single-user wealth management application: net worth, investments,
pensions, budgeting, subscriptions, goals, UK allowances, projections, reports
and explanatory AI agents. It is a personal tool, not a public advice service,
and nothing in it is regulated financial advice.

> **Status.** Runs end to end in demonstration mode with synthetic data, and
> the database schema is tested on PostgreSQL. It has **not** yet been run
> against a live Supabase project, because creating one needs your approval.
> See [docs/LIMITATIONS.md](docs/LIMITATIONS.md) for everything that is
> unverified, approximate or not built.

## Try it in two minutes (no accounts needed)

```bash
cd wealthos
npm install
WEALTHOS_DEMO_MODE=true npm run dev      # http://localhost:3000
```

Demonstration mode serves made-up figures from memory, labels every screen as
demonstration data, never contacts an AI provider and resets on restart.

## Run it with your own data

1. Create a Supabase project (this is the step that may cost money — see
   [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)).
2. Apply `supabase/migrations/` and **turn public sign-ups off**.
3. Create your one user in the Supabase dashboard.
4. Copy `.env.example` to `.env.local` and fill in the Supabase values.
5. `npm run dev`, sign in, then switch on two-step verification in Settings.

Without Supabase values and without demo mode, the app shows a setup screen
and nothing else.

## What is in it

| Screen | What it does |
|---|---|
| Overview | Nine widgets you can reorder and hide: net worth, breakdown, cash flow, gains, asset mix, history, projection, goals, upcoming bills |
| Net Worth | Accounts and liabilities, history from snapshots |
| Investments / Pensions | Holdings, allocation, region and sector exposure, concentration warnings, fees, dividends, realised and unrealised gains, time- and money-weighted returns; CSV import |
| Wealth Simulator | Compound growth with fees, inflation, rising contributions and one-off deposits; three scenarios; age milestones; financial-independence estimate; optional seeded Monte Carlo; save and compare |
| Budget / Transactions | Category budgets, savings rate, search and filters, CSV import |
| Subscriptions | Renewals, annual cost, price history, value rating |
| Financial Goals | Progress, required monthly saving, on-track status |
| UK Finance | Allowances and bands per tax year with GOV.UK links and how each figure was checked; income tax, NI and pension relief calculators |
| AI Intelligence | Seven agents that explain figures calculated by the app |
| Reports | Eight reports as PDF, Excel and CSV; full JSON export |
| Automations | Eight scheduled jobs with run history, retries and notifications |
| Settings | Profile, assumptions, theme, AI consent and scopes, two-step verification, export, delete everything |

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` / `npm run typecheck` | Static checks |
| `npm test` | Unit tests (Vitest): finance engines, UK tax, CSV, rate limiter, AI prompt and permissions, reports, job runner |
| `npm run test:db` | Applies migrations to a throwaway PostgreSQL and runs row-level security tests |
| `npm run e2e` | Playwright against the production build in demo mode (run `npm run build` first) |
| `npm run icons` | Regenerates favicons and PWA icons from `public/brand/mark.svg` |

## Layout

```
src/app/(app)/        the 14 screens
src/app/api/          cron, health, reports, export
src/app/login/        sign-in, MFA
src/lib/finance/      pure calculation engines
src/lib/uk/           tax years (sourced) and tax calculations
src/lib/data/         schema (zod), Store interface, Supabase and demo stores
src/lib/ai/           agents, fact packs, prompt, providers
src/lib/reports/      report builders; CSV, XLSX, PDF writers
src/lib/jobs/         job registry and runner
src/lib/insights.ts   the one place screens, reports and agents get figures
supabase/             migrations, config, RLS tests
tests/                unit and e2e
docs/                 calculations, security, deployment, limitations
```

## Documentation

- [docs/CALCULATIONS.md](docs/CALCULATIONS.md) — every formula and assumption
- [docs/SECURITY.md](docs/SECURITY.md) — controls, and what each one does not cover
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — deploy, schedule jobs, back up, roll back
- [docs/LIMITATIONS.md](docs/LIMITATIONS.md) — known gaps
- `public/brand/README.md` — replacing the placeholder logo

Project rules for AI coding sessions live in the repository's root `CLAUDE.md`
and `.claude/skills/`.
