---
name: portfolio-analysis
description: Covers WealthOS investment analytics - valuation, allocation, look-through exposure, concentration, fees, realised gains and TWR/MWR returns from manually entered or CSV-imported holdings. Use when working on the Investments or Pensions pages, src/lib/finance/portfolio.ts or returns.ts, holdings CSV import, or anything that describes how investment data reaches the app.
---

# Portfolio analysis

## Purpose

Produce honest portfolio figures from the data the user has entered, say plainly when there is
not enough data, and never suggest the app is connected to a broker.

## When to use

- Changing `wealthos/src/lib/finance/portfolio.ts`, `returns.ts`, or `buildPortfolio` in
  `wealthos/src/lib/insights.ts`.
- Building or reviewing investment, pension, allocation, exposure, fee or performance views.
- Changing holdings or investment-transaction forms (`src/lib/fields.ts`) or
  `importHoldingsCsv` in `src/app/actions.ts`.
- Writing copy, docs or AI prompts that describe where investment data comes from.

## Workflow

1. Read `portfolio.ts`, `returns.ts`, `buildPortfolio` and the `returns` and `portfolio` cases
   in `wealthos/tests/unit/finance.test.ts`.
2. Get data through the Store: `loadDataset(store)` then `buildPortfolio(dataset, classes,
   now)`. Pages and reports read the `PortfolioView`; they do not recompute figures.
3. Value a holding as `units × price` (`holdingValue`). An account with no holdings uses its
   manual `balance` (`accountValue`). Show the holding's `price_date` so stale prices are
   visible.
4. Allocation: use `allocationBy` with a label function. `buildPortfolio` already provides
   `byAssetClass`, `byAccount` and `byWrapper` (ISA, Pension, General).
5. Look-through exposure: use `exposure(holdings, "region" | "sector")`. A holding's
   `region_weights` / `sector_weights` map (percentages, e.g. `{"United States": 62}`) is
   split across its entries; totals above 100 are scaled down, any shortfall below 100 goes to
   "Unclassified". With no map, the single `region` / `sector` label takes the whole value.
6. Concentration: use `concentration(holdings, thresholds)`. Pass thresholds from the user's
   settings, not constants in a component. Today only `concentration_single_pct` is a setting;
   the top-three (60%) and region (70%) limits are fixed in `buildPortfolio`, so a new
   threshold needs a field in `settingsSchema` first. Show the flags as prompts to review. The single-holding flag applies only to holdings of kind `share`; funds
   count as one position and are looked through in the exposure views.
7. Returns: `timeWeightedReturn(valuations, flows)` needs at least two dated valuations;
   `xirr(flows)` needs at least one inflow and one outflow more than a day apart. Both return
   `null` otherwise, and `annualised` is `null` for periods under 30 days.
8. When a return is `null`, render an explanation and the action that fixes it, for example
   "Not enough data yet — record at least two valuations". Never render 0%, a dash that looks
   like a value, or an estimate.
9. Fees: `fees(holdings, accounts)` combines each holding's `ocf_pct` with the account's
   `platform_fee_pct`. Label the result an estimate at today's values.
10. Realised gains: `realisedGains` replays buys and sells through an average-cost pool. Label
    it a management figure, not a Capital Gains Tax computation.
11. Add or update Vitest cases with hand-worked values for anything changed, then run the
    Validation list.

## Constraints

- Data enters by manual entry and CSV import only. No live broker, platform, bank or market
  data integration exists. InvestEngine, Plum, Vanguard, Trading 212 and similar are just
  account names and providers the user types in.
- Never write copy, labels, docs, tooltips or AI output that implies a live connection: no
  "connected", "synced", "linked account", "live price" or "real-time". Say "entered by you"
  or "imported from CSV" and show the date the price or valuation was recorded.
- Never scrape a provider's website or app, automate a login, or ask for, accept or store a
  broker username, password, API key or session cookie. There is no field for them and none
  may be added.
- If an integration is ever proposed, stop and ask the user; it needs an official API with
  read-only scope, a security review and documented limitations before any code is written.
- CSV import: required columns `name`, `units`, `price`, `book_cost`; optional `symbol`,
  `kind`, `asset_class`, `ocf_pct`, `region`, `sector`, `price_date`. Limits are 2 MB and
  2,000 rows. Every row is validated with the zod schema; invalid rows are reported by row
  number, never silently dropped or repaired.
- TWR treats each flow as arriving at the end of the valuation period it falls in. It is exact
  only when a valuation is recorded on each flow date; say so where the figure is shown.
- Past returns are facts about recorded data. Never extrapolate them into an expected future
  return; projections use the user's stated assumption from settings.
- Concentration thresholds are user-configurable rules of thumb, not regulatory limits and not
  advice to buy or sell. No output recommends a specific security, fund or trade.
- All maths stays in `src/lib/finance` as pure functions (see financial-calculations). No
  arithmetic in components or prompts.
- Charts follow the wealthos-design rules: fixed colour slots, extras folded into "Other",
  "Show as table" available.

## Validation

- `npm test` passes; new or changed functions have hand-worked cases, including the `null`
  paths.
- With one valuation or no cash flows, the performance area shows the "not enough data"
  message and no percentage.
- Exposure weights sum to 1 and "Unclassified" appears when weights fall short of 100.
- Changing `concentration_single_pct` in Settings changes the flags.
- Importing a CSV with a bad row reports that row number and imports the valid rows.
- Searching the diff for "connected", "sync", "live" and "real-time" finds no claim of a
  broker link.
- Prices and valuations display their dates; fees and realised gains carry their caveats.
