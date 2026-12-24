# Calculations

Every figure shown in the app, in a report or to an AI agent is produced by the
pure functions below. They take plain inputs, have no clock or network access
unless a date is passed in, and are unit-tested (`npm test`). Language models
never do arithmetic for the app.

Projections are illustrations of the stated assumptions. They are not
forecasts or guarantees.

## Money and rounding

Stored as `numeric(14,2)` in the database; unit counts as `numeric(20,6)`.
In code, values are rounded to pence at the boundaries (`src/lib/money.ts`),
not at every intermediate step.

## Compound growth — `src/lib/finance/compound.ts`

- Monthly simulation. Net annual rate = growth − fees; monthly rate is the
  geometric equivalent, `(1 + r)^(1/12) − 1`.
- Contributions are added at the end of each period (monthly, or converted from
  weekly/annual), and rise once a year by the chosen percentage.
- One-off deposits land at the start of their year.
- "Today's money" divides by `(1 + inflation)^years`.
- Three scenarios shift the growth rate: conservative −2 points, moderate as
  entered, optimistic +2 points.
- `monthsToTarget` steps until the target is met (cap 100 years).
- Financial independence: target pot = yearly spending ÷ withdrawal rate, in
  today's money; reached when the inflation-adjusted balance passes it. The
  withdrawal rate is a rule of thumb, not a safe-spending guarantee.

## Monte Carlo — `src/lib/finance/montecarlo.ts`

- 1,000 runs by default; yearly returns drawn from a normal distribution with
  the entered mean and volatility; fixed seed (mulberry32), so the same inputs
  always give the same result.
- Reports the 10th, 50th and 90th percentiles and the share of runs reaching
  the target.
- Simplifications: returns are independent year to year, normally distributed,
  with no fat tails, no correlation between assets and no sequence-specific
  fees or taxes. Real markets are rougher than this.

## Returns — `src/lib/finance/returns.ts`

- **Money-weighted (XIRR):** Newton's method with a bisection fallback on dated
  cash flows; returns `null` when there is no sign change or no convergence.
- **Time-weighted:** chains sub-period returns between valuations, removing the
  effect of deposits and withdrawals. Flows are treated as arriving at the end
  of the sub-period. Needs at least two valuations.
- Periods under a year are not annualised.

## Portfolio — `src/lib/finance/portfolio.ts`

- Value = units × latest entered price. Prices are whatever you typed or
  imported; there is no live price feed.
- Unrealised gain = value − book cost. Realised gain comes from recorded sales
  (proceeds − cost you enter).
- Allocation by asset class, region and sector uses per-holding weights when
  given, otherwise the holding's single region/sector.
- Concentration warnings: any holding above your threshold (default 25%), the
  top three above 60%, any region above 70%. The last two are fixed.
- Weighted fund charge (OCF) plus platform fee gives the yearly cost estimate.

## Budget — `src/lib/finance/budget.ts`

- Savings rate = (income − spending) ÷ income over the last three complete
  months. Transfers between your own accounts are excluded.
- Emergency cover = emergency-fund cash ÷ average monthly spending.
- Recurring items are normalised to a monthly amount (weekly × 52 ÷ 12, etc.).

## UK tax — `src/lib/uk/`

- `tax-years.ts` holds every threshold with its GOV.UK URL, the date checked
  and the method: `page` (read on GOV.UK), `search` (confirmed via search
  results only) or `unverified`. **All current figures are `search`**, because
  gov.uk could not be reached from the build environment. The UK Finance screen
  shows this beside each figure.
- Income tax: England, Wales and Northern Ireland bands only. Personal
  Allowance tapers by £1 for every £2 above the taper threshold. Scottish
  rates, Marriage Allowance, dividend and savings tax are not modelled.
- National Insurance: Class 1 employee, annualised.
- Pension tax relief: relief at source and salary sacrifice, simplified; the
  tapered annual allowance and carry-forward are not modelled.
- Unknown tax years are refused rather than guessed.
