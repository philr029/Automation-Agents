# Fliply: a reselling assistant

**Why:** a reseller's money is made or lost at the moment of buying. Fliply
answers "what is the most I should pay for this?" from real sold prices, then
helps list the item and records what actually happened.

**For:** one reseller, running it from this project's command line.

## Goals

- Verdict on an item: BUY, HAGGLE or SKIP, with likely sale price, fees,
  postage, profit and the most to pay.
- A ready-to-paste listing for eBay, Vinted or Facebook Marketplace.
- A stock list: cost, sale, real profit, and anything unsold for 30 days.

## Rules

- No invented prices. Fewer than three sold prices means no verdict.
- Python does the sums, from fee rates the user can edit. The model never does.
- Nothing is ever bought, posted or messaged. Dry run covers every write.

## Not included

Photo recognition, automatic price lookups, posting to marketplaces, accounts.

## Approaches

1. **New agent plus a `resale` toolkit (picked).** Fits how the project works
   and keeps the sums in tested code.
2. Prompt-only agent using the existing CSV tools. Less code, but the model
   would do the arithmetic and could overwrite the stock list.
3. Standalone web app. Right for a product with many users; too much for one.

## Decisions made by the builder

- Likely sale price is the median sold price, so one freak sale can't move it.
- Most to pay = the highest price that still leaves both a £10 profit and a 50%
  return. HAGGLE means the asking price is up to 25% above that.
- Settings live in `fliply/settings.json`, stock in `fliply/stock.csv`, listings
  in `fliply/listings/`, all inside the workspace.
- Default fees are starting estimates: eBay 12.8% + £0.30, Vinted and Facebook
  zero. Fees vary by account, category and country, so the user must check them.
- The agent gets no general file-writing tool, so it can't bypass the stock tools.
