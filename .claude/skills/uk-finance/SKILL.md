---
name: uk-finance
description: Maintains UK tax-year data and tax arithmetic in WealthOS - sourced, dated thresholds in src/lib/uk/tax-years.ts and pure calculations in src/lib/uk/tax.ts. Use when adding a tax year, changing or checking any allowance, band or rate (income tax, NI, ISA, pension, CGT, dividends, savings, State Pension), or building UI that shows UK tax figures.
---

# UK finance

## Purpose

Keep every UK tax figure in one data file with its source, verification date and verification
method, so the app never shows an unsourced or silently outdated number, and never presents an
estimate as tax advice.

## When to use

- Adding a new tax year or updating a figure after a Budget or fiscal statement.
- Writing or changing a calculation that uses a UK allowance, threshold, band or rate.
- Building or reviewing the UK Finance page, take-home estimate, ISA or pension allowance
  trackers, or any report or AI fact that quotes a UK tax figure.
- Re-verifying figures currently marked `search` or `unverified`.

## Workflow

1. Read `wealthos/src/lib/uk/tax-years.ts` (data: `Sourced<T>`, `TaxYearRules`, `TAX_YEARS`,
   `CURRENT_TAX_YEAR`, `getTaxYear`, `hasTaxYear`, `REFERENCE_LINKS`) and
   `wealthos/src/lib/uk/tax.ts` (logic). Read `wealthos/tests/unit/uk-tax.test.ts`.
2. To add a tax year:
   1. Copy the latest entry in `TAX_YEARS` and set `taxYear` (`"2027-28"` form), `label` and
      `status` (`past`, `current` or `announced`). Update the status of older entries.
   2. Open each source page on GOV.UK (or HMRC / legislation.gov.uk) and re-check every value
      in every `Sourced` block. Do not carry a figure forward unchecked.
   3. For each block set `source` to the exact page URL, `verifiedOn` to today's date, and
      `method` honestly: `page` only if you read the figure on the page itself; `search` if it
      came from a search extract attributed to that page; `unverified` if carried forward.
   4. Update `CURRENT_TAX_YEAR` and the `tax_year` default in `src/lib/data/schema.ts` only
      when the new year actually starts (6 April).
   5. Add or update tests with hand-worked values for the new year.
3. To change one figure: edit its `value`, and update `source`, `verifiedOn` and `method` in
   the same block. Add a `note` when the figure has a caveat.
4. To add a new kind of rule: add a `Sourced<…>` field to `TaxYearRules`, fill it for every
   year in `TAX_YEARS`, then write the pure function in `tax.ts` that takes `rules:
   TaxYearRules` as a parameter.
5. In the UI, show beside every UK figure: the tax year label, a link to `source`, the
   `verifiedOn` date and the method. Use `formatDate` from `src/lib/dates.ts`.
6. When `method` is `search` or `unverified`, say so in plain words next to the figure, for
   example "Not checked against the source page" in a `Note kind="warning"`.
7. Run `npm test` and complete the Validation list.

## Constraints

- `tax-years.ts` is data, not logic; `tax.ts` is logic with no figures. Never type a threshold,
  band limit, allowance or rate anywhere else: not in components, pages, tests' production
  helpers, prompts, reports or seed data.
- Every rule is a `Sourced<T>` with `value`, `source`, `verifiedOn` and `method`. Sources must
  be GOV.UK, HMRC or legislation.gov.uk pages.
- Never mark a figure `page` unless the source page was opened and read. Never describe a
  `search` or `unverified` figure as verified, confirmed or official in the UI, docs, commit
  messages or AI output.
- Current state: www.gov.uk was not reachable from the build sandbox on 16 Dec 2026, so no
  entry is `page`. The existing entries are `search`, and several blocks are `unverified`.
  They must be re-verified against the linked pages before anyone relies on them.
- Scope of the model: an employee in England, Wales or Northern Ireland with employment income
  only. Not modelled: Scottish bands, Marriage Allowance, Blind Person's Allowance, student
  loans, benefits in kind, High Income Child Benefit Charge, multiple employments. State these
  limits wherever the estimate is shown.
- Known simplifications to keep visible: NI is annualised (payroll works per pay period);
  `takeHome` treats the pension percentage as salary sacrifice; `isaUsage` counts contributions
  and does not net off withdrawals; `pensionUsage` ignores carry-forward, taper and the MPAA;
  `capitalGainsTax` and `dividendTax` take the taxpayer's band as an input.
- Tax years run 6 April to 5 April. Use `taxYearOf` and `taxYearBounds` from
  `src/lib/dates.ts`; do not reimplement the boundary.
- Output is educational. Never write "you should", "you owe" or "you will pay". Say "estimate"
  and point to GOV.UK or a qualified adviser. Label these sections with `Note
  kind="education"`.
- Do not invent a figure for a year that has not been announced. Omit the year instead.
- Calculations follow the financial-calculations skill: pure, deterministic, tested.

## Validation

- `npm test` passes, including the test that every rule carries a gov.uk or legislation source
  and a verification date.
- Every `Sourced` block touched has a URL that resolves to the page holding that figure, a
  `verifiedOn` equal to the day it was checked, and a `method` that matches what was done.
- Searching `wealthos/src` outside `src/lib/uk/tax-years.ts` for the changed figures (for
  example `12570`, `12_570`, `20000`) finds no hardcoded copy.
- The UK Finance UI shows source link, tax year and verification date for each figure, and a
  visible caveat for `search` and `unverified` entries.
- The page carries the "educational, not tax advice" statement and the scope limits.
- `wealthos/docs/CALCULATIONS.md` and `wealthos/docs/LIMITATIONS.md` reflect the change and
  record which figures remain unverified.
