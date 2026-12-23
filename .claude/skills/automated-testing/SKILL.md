---
name: automated-testing
description: Testing rules for WealthOS - Vitest unit tests in tests/unit, Playwright end-to-end tests in tests/e2e against demo mode, and the full check sequence (typecheck, lint, test, e2e, build). Use when adding or changing any feature, calculation, security helper, migration or page, when a test fails, or before declaring work complete.
---

# Automated testing

## Purpose

A feature is not complete until it is tested. This skill says what to test, where the tests
live, how to run them, and how to report honestly what was and was not covered.

## When to use

- Adding or changing code in `wealthos/src`, or a migration in `wealthos/supabase/migrations`.
- Fixing a bug (write the failing test first).
- Before saying a task is done, before a commit, and before a deployment.
- When a check fails and needs diagnosing.

## Workflow

1. Decide the level. Pure logic (`src/lib/finance`, `src/lib/uk`, `src/lib/dates.ts`,
   `src/lib/money.ts`, `src/lib/csv.ts`, `src/lib/security`) gets Vitest unit tests. User
   journeys through pages get Playwright tests. Policies get database tests.
2. Unit tests go in `wealthos/tests/unit/*.test.ts`. The config is `wealthos/vitest.config.mts`:
   node environment, `@` aliased to `src`, and `server-only` aliased to
   `tests/unit/server-only-stub.ts` so server modules can be imported.
3. For finance and tax maths, work the expected value by hand or from an independent closed
   form and put the working in the test name or a comment, as in
   `tests/unit/compound.test.ts` and `tests/unit/uk-tax.test.ts`. Use `toBeCloseTo` for
   floating-point results and exact equality for pence-rounded or integer results.
4. Pass time and randomness in: give functions a fixed `now` and a fixed `seed`. Never let a
   test depend on today's date, the time zone or `Math.random`.
5. Test security helpers directly: `csvCell` neutralises cells starting with `=`, `+`, `-`,
   `@`; `hit` / `limit` allow up to the limit, reject after it and reset after the window (use
   the `now` parameter and `_resetForTests`); zod schemas reject out-of-range and oversized
   input; the cron secret check rejects missing and wrong values.
6. Test the "not enough data" paths: functions that return `null` (`xirr`,
   `timeWeightedReturn`, `monthsToTarget`) and empty-array inputs.
7. End-to-end tests go in `wealthos/tests/e2e`. Run the app in demo mode
   (`WEALTHOS_DEMO_MODE=true`, with no `SUPABASE_URL` set, because Supabase takes precedence
   when configured). Demo data is synthetic and held in memory, so tests may create, edit and
   delete freely; each server start begins from the seeded state.
8. In e2e tests, cover per feature: the page renders with the demo label; create, edit and
   delete through the dialog; validation errors appear next to the field; the chart's "Show
   as table" toggle works; empty state appears after deleting the data; keyboard-only
   completion of the main form. Select by role and accessible name, not CSS classes.
9. Use the Playwright browser already installed on the machine; do not download browsers
   during a task. Run with tracing off: `npm run e2e -- --trace off`.
10. Test row-level security against a local Postgres (the Supabase local stack, or Postgres
    with the `auth` schema, `auth.uid()`, `auth.jwt()` and the `authenticated` and `anon`
    roles stubbed). Apply all migrations, create two users, and assert that one cannot read,
    insert for, update or delete the other's rows, and that `delete_my_data()` clears
    everything for the caller only. `npm run test:db` does this on a throwaway cluster
    (`scripts/test-db.sh`, `supabase/tests/`); add a case there for every new table.
11. Run the full sequence from `wealthos`, in this order, and fix failures before moving on:
    `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:db`, `npm run build`,
    `npm run e2e` (the end-to-end tests run against the production build).
12. Report the result: which commands ran, pass or fail counts, and anything not tested with
    the reason.

## Constraints

- Synthetic data only. Never use real names, balances, account details or a production
  database in tests, fixtures, snapshots, screenshots or traces.
- Never point e2e tests at a configured Supabase project or call a real AI provider; stub the
  provider interface.
- Do not delete, skip (`it.skip`, `test.fixme`), loosen or rewrite a failing test to make it
  pass without understanding the failure. If the test is wrong, say why in the change.
- Do not assert on a function's own output copied into the test; expected values must have an
  independent derivation.
- No snapshot tests for financial figures; assert the numbers explicitly.
- No arbitrary sleeps in e2e tests; wait on roles, text or network completion.
- Unit tests must not perform I/O, need network access or depend on execution order.
- Do not claim something is tested when only part of it ran. If a command is unavailable (for
  example a script missing from `package.json`, no database for RLS tests, no browser), say
  so and state what remains unverified. The equivalents are `npx tsc --noEmit`,
  `npx vitest run` and `npx playwright test --trace off`.
- Do not install or upgrade test tooling, or change `vitest.config.mts` include paths, without
  asking.
- Before writing Next.js test setup (web server command, route handlers), read the relevant
  guide in `wealthos/node_modules/next/dist/docs/`, as `wealthos/AGENTS.md` requires.

## Validation

- Every new or changed function in `src/lib/finance` and `src/lib/uk` has unit tests with
  hand-worked expected values and edge cases.
- Every new security helper or guard has a test for both the allowed and the rejected case.
- Every new page or user-facing flow has at least one e2e test that passes in demo mode.
- Every new table has RLS tests, or the report states that they could not be run and why.
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run e2e -- --trace off` and
  `npm run build` all exit 0, or each failure is reported with its output.
- Running the unit suite twice in a row gives the same result.
- The final message and `wealthos/README.md` state what was tested and what was not.
