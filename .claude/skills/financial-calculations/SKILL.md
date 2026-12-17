---
name: financial-calculations
description: Governs how WealthOS computes money figures - pure, deterministic, unit-tested functions in src/lib/finance and src/lib/uk with documented conventions. Use when adding or changing any formula, projection, simulation, return measure, budget or tax calculation, or when a displayed number looks wrong.
---

# Financial calculations

## Purpose

Every number WealthOS shows must come from a small, pure, tested function, so that it is
reproducible, explainable and the same on every screen, report, job and AI narrative.

## When to use

- Adding or changing a function in `wealthos/src/lib/finance` or `wealthos/src/lib/uk`.
- Adding a figure to `wealthos/src/lib/insights.ts`, a page, a report or an AI fact pack.
- Investigating a wrong or inconsistent figure.
- Reviewing code that does arithmetic on money, rates or dates.

## Workflow

1. Read the existing module first: `compound.ts` (projection engine, scenarios, FI estimate,
   goal maths), `montecarlo.ts`, `returns.ts` (XIRR, time-weighted return), `portfolio.ts`,
   `budget.ts`, and `src/lib/uk/tax.ts`. Reuse before adding.
2. Write the formula down in words with its assumptions before coding it. If no existing
   convention covers it, decide the convention explicitly (timing, compounding, sign).
3. Implement it as an exported pure function in the matching module. Inputs are plain numbers,
   ISO date strings and plain row-shaped objects (`HoldingLike`, `TxLike`, …); output is a plain
   object. Add a doc comment stating the formula, sign convention and what is not modelled.
4. If the function needs "today", take it as a parameter (`now: Date` or an ISO date). Callers
   such as `buildOverview(d, now)` pass it in.
5. If the function needs randomness, take a `seed` and use `seededRandom` from `montecarlo.ts`.
6. Return `null` when the inputs cannot support a meaningful answer (as `xirr`,
   `timeWeightedReturn`, `monthsToTarget` and `emergencyCoverMonths` do). Do not return 0 or a
   guess.
7. Work two or three cases by hand (or with a closed form such as `futureValue`) and add them
   as Vitest cases in `wealthos/tests/unit`, next to the related tests. State the working in
   the test name or a comment, e.g. "£30,000 → 20% of £17,430".
8. Add edge cases: zero, negative, empty arrays, zero rate, zero years, division by zero.
9. Wire it into `src/lib/insights.ts` if a page, report, job or agent needs it, so all of them
   read the same figure.
10. Document the new formula and its assumptions in `wealthos/docs/CALCULATIONS.md`.
11. Run `npm test` in `wealthos`, then the rest of the Validation list.

## Constraints

- No I/O in `src/lib/finance` or `src/lib/uk`: no Store, no fetch, no file access, no
  `process.env`, no `server-only` imports. They may import only each other, `src/lib/money.ts`
  and `src/lib/dates.ts`.
- No `Date.now()`, `new Date()` without an argument, or `Math.random()` inside these modules.
- Deterministic: the same inputs always give the same output. Monte Carlo is reproducible for a
  given seed and capped at 20,000 runs.
- A language model never does arithmetic. Models narrate figures that these functions produced;
  they do not compute, round, total or convert anything.
- Projection conventions (do not change without updating tests and docs):
  - Time steps are months. Net annual rate = (1 + return) × (1 − fee) − 1; the monthly rate is
    its twelfth root, so twelve steps compound to exactly the annual figure.
  - Contributions are paid at the end of each month.
  - Weekly amounts convert to monthly as × 52 / 12. Other frequencies use `PER_YEAR` and
    `toMonthly` in `src/lib/dates.ts`.
  - Contributions step up once a year; a one-off deposit lands at the end of its month
    (month 0 adds to the starting balance).
  - Real terms = nominal ÷ (1 + inflation)^years.
- Rates enter as percentages (7 means 7%) in function inputs and settings; ratios (0.07) are
  used for weights and returned rates. Name parameters with a `Pct` suffix when they are
  percentages.
- Budget sign convention: income positive, spending negative, transfers excluded.
  XIRR sign convention: money paid in is negative, money out and the closing value positive.
- Amounts are plain numbers in pounds. Do not round inside calculations; round at the boundary
  with `round2`, and format with `formatGBP`, `formatGBP2`, `formatPct`. Divide with `safeDiv`
  where the divisor can be zero.
- Dates are ISO `YYYY-MM-DD` strings handled in UTC through `src/lib/dates.ts`.
- Projections, scenarios and Monte Carlo bands are projections on stated assumptions. Never
  name, comment or display them as forecasts, expected outcomes or guarantees. The scenario
  spread is a sensitivity band, not a confidence interval.
- State the limits of a simplified method in its doc comment and in the UI, as `realisedGains`
  does (average-cost pool, not a Capital Gains Tax computation).
- UK thresholds and rates are never typed into a formula; they come from `TaxYearRules` (see
  the uk-finance skill).

## Validation

- `npm test` passes, and the new function has cases whose expected values were worked by hand
  or from an independent closed form, not copied from the function's own output.
- Searching the changed files in `src/lib/finance` and `src/lib/uk` for `Date.now`,
  `new Date()`, `Math.random`, `fetch(`, `process.env` and `server-only` finds nothing.
- Calling the function twice with the same inputs gives identical output.
- Insufficient-data cases return `null` and are tested.
- `wealthos/docs/CALCULATIONS.md` describes the formula, conventions and what is not modelled.
- Any screen showing the result labels future values as projections with their assumptions.
- `npm run typecheck` and `npm run lint` pass.
