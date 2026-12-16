# Known limitations

Stated plainly so nothing here is mistaken for finished or verified.

## Not yet done or not verified

- **No live Supabase project has been used.** Sign-in, MFA enrolment and the
  Supabase data store are written and type-checked, and the schema and its
  row-level security pass tests on plain PostgreSQL with a stand-in for
  Supabase's `auth` schema. They have not been exercised against the real
  service. Expect to find and fix small issues on first connection.
- **UK tax figures are confirmed by web search only.** GOV.UK could not be
  reached while building, so every threshold is marked `search`, not `page`.
  Check them against the linked GOV.UK pages before relying on them, and when
  a new tax year starts add it to `src/lib/uk/tax-years.ts`.
- **AI providers have not been called with real keys.** The Anthropic adapter
  uses the official SDK and type-checks; the OpenAI and Gemini adapters use
  plain HTTP and need a model name set. All three are untested live. The local
  (no-AI) insights are tested.
- **The logo is a placeholder.** No official PR AI artwork was supplied, so a
  plain wordmark stands in. Replace the files in `public/brand/` (see its
  README) and run `npm run icons`.
- **No dynamic security scan** (see SECURITY.md).
- **Accessibility** was built to WCAG 2.2 AA patterns (labels, focus, contrast
  tokens, table views for charts, 44px targets) but has not been audited with
  a screen reader or automated checker.

## By design

- **No live integrations.** InvestEngine, Plum and pension providers do not
  offer documented, authorised personal APIs that this app could use, so there
  are none. Data comes from manual entry and CSV import. No screen scraping.
- **No live prices.** Holdings are valued at the last price you entered.
- **One currency (GBP), one user.**
- **Agents explain; they do not act.**

## Simplifications

- Tax: England, Wales and Northern Ireland income tax bands; no Scottish
  rates, dividend or savings tax, capital gains computation, Marriage
  Allowance, tapered annual allowance or carry-forward.
- Monte Carlo uses independent, normally distributed yearly returns.
- Time-weighted return needs valuations you record; with few valuations it is
  coarse.
- Two concentration thresholds (top three holdings 60%, one region 70%) are
  fixed in code; only the single-holding threshold is a setting.
- CSV import expects the column names shown on the import panel; it does not
  auto-detect each provider's export format.
- Reports are generated on demand and not stored; PDF uses a standard font, so
  characters outside Western European text are replaced.
- Dashboard widgets are reordered with buttons, not drag and drop.
- Rate limits are per server instance (see SECURITY.md).
- Job failure alerts go to the in-app list and an optional webhook; there is
  no email sender.
- The "Backup check" job verifies readability; it does not create backups.
- Offline: the installed app shows an offline page; no data is cached.
- Demo mode data lives in server memory, is shared by everyone who can reach
  that server and resets on restart. Do not expose a demo-mode server publicly
  with anything but synthetic data.
