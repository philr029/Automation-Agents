import { LineChart as LineIcon, TriangleAlert } from "lucide-react";
import { BarsChart, Donut } from "@/components/charts";
import { CsvImport } from "@/components/csv-import";
import { EntityDialog } from "@/components/entity-form";
import { Badge, Card, CardBody, CardHeader, Delta, EmptyState, Note, Stat, TableWrap, Td, Th } from "@/components/ui";
import type { AccountClass } from "@/lib/data/schema";
import { ACCOUNT_TYPES } from "@/lib/data/schema";
import { formatDate, formatMonth, todayISO } from "@/lib/dates";
import { accountFields, holdingFields, investmentTxFields, valuationFields } from "@/lib/fields";
import { holdingValue } from "@/lib/finance/portfolio";
import { accountClass, buildPortfolio, type Dataset } from "@/lib/insights";
import { formatGBP, formatGBP2, formatPct, formatSignedGBP, formatSignedPct, safeDiv, sum } from "@/lib/money";

const TX_LABEL: Record<string, string> = {
  contribution: "Contribution",
  withdrawal: "Withdrawal",
  buy: "Buy",
  sell: "Sell",
  dividend: "Dividend",
  interest: "Interest",
  fee: "Fee",
};

/** Shared by Investments and Pensions: the same analysis over a different set of accounts. */
export function PortfolioView({ data, classes, now, noun }: { data: Dataset; classes: AccountClass[]; now: Date; noun: string }) {
  const p = buildPortfolio(data, classes, now);
  const today = todayISO(now);
  const types = Object.entries(ACCOUNT_TYPES)
    .filter(([, v]) => classes.includes(v.cls))
    .map(([k]) => k);
  const accountOpts = p.accounts.map((r) => ({ value: r.account.id, label: r.account.name }));
  const ids = new Set(accountOpts.map((a) => a.value));
  const holdingOpts = data.holdings.filter((h) => ids.has(h.account_id)).map((h) => ({ value: h.id, label: h.name }));
  const txs = data.investmentTxs.filter((t) => ids.has(t.account_id));
  const hName = new Map(data.holdings.map((h) => [h.id, h.name]));
  const aName = new Map(data.accounts.map((a) => [a.id, a.name]));
  const bookCost = sum(p.accounts.map((r) => r.bookCost));
  const gain = sum(p.accounts.map((r) => r.gain));
  const hFields = holdingFields(accountOpts, today);
  const tFields = investmentTxFields(accountOpts, holdingOpts, today);

  const actions = (
    <div className="no-print mb-4 flex flex-wrap items-center gap-2">
      <EntityDialog table="accounts" fields={accountFields(types)} title="Add account" />
      {accountOpts.length > 0 ? (
        <>
          <EntityDialog table="holdings" fields={hFields} title="Add holding" trigger={<TriggerButton>Add holding</TriggerButton>} />
          <EntityDialog table="investment_transactions" fields={tFields} title="Add transaction" trigger={<TriggerButton>Add transaction</TriggerButton>} />
          <EntityDialog table="valuations" fields={valuationFields(accountOpts, today)} title="Record valuation" description="The total value of an account on a date. Regular valuations make the return figures more accurate." trigger={<TriggerButton>Record valuation</TriggerButton>} />
          <CsvImport kind="holdings" accounts={accountOpts} />
        </>
      ) : null}
    </div>
  );

  if (p.accounts.length === 0) {
    return (
      <>
        {actions}
        <Card>
          <EmptyState icon={<LineIcon />} title={`No ${noun} accounts yet`} body="Add an account, then add its holdings by hand or from a CSV export. There is no live connection to any provider." />
        </Card>
      </>
    );
  }

  return (
    <>
      {actions}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="lg:col-span-2">
          <CardBody className="grid grid-cols-2 gap-6 lg:grid-cols-4">
            <Stat label="Total value" value={<span className="tabular">{formatGBP(p.totalValue)}</span>} />
            <Stat label="Unrealised gain" value={<span className="tabular">{formatSignedGBP(gain)}</span>} sub={<Delta value={gain} label={formatSignedPct(safeDiv(gain, bookCost))} />} />
            <Stat
              label="Time-weighted return"
              value={p.twr ? formatSignedPct(p.twr.annualised ?? p.twr.cumulative) : "—"}
              sub={p.twr ? `${p.twr.annualised != null ? "a year, " : "total, "}${formatDate(p.twr.from)} to ${formatDate(p.twr.to)}` : "Needs two or more valuations"}
            />
            <Stat label="Money-weighted return" value={p.mwr != null ? formatSignedPct(p.mwr) : "—"} sub={p.mwr != null ? "a year (XIRR)" : "Needs valuations and cash flows"} />
          </CardBody>
          <CardBody className="pt-0">
            <Note kind="fact">
              Time-weighted return measures the investments themselves, ignoring when you paid in. Money-weighted return reflects your own timing. Both are calculated from the valuations and transactions you have recorded, so they are only as complete as those records.
            </Note>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="By asset class" />
          <CardBody>
            <Donut slices={p.byAssetClass} label="Value by asset class" />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="By account" />
          <CardBody>
            <Donut slices={p.byAccount} label="Value by account" />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Geographic exposure" description="Looks through funds where you have entered a regional breakdown." />
          <CardBody>
            <Donut slices={p.regions} label="Value by region" format="gbp" />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Sector exposure" description="Looks through funds where you have entered a sector breakdown." />
          <CardBody>
            <Donut slices={p.sectors} label="Value by sector" />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Concentration" description={`Largest positions. Equivalent to about ${p.concentration.effectiveHoldings.toFixed(1)} equal-sized holdings.`} />
          <CardBody className="space-y-3">
            <ul className="space-y-2 text-sm">
              {p.concentration.top.map((s) => (
                <li key={s.label} className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-ink-2">{s.label}</span>
                  <span className="tabular shrink-0">{formatPct(s.weight)}</span>
                </li>
              ))}
            </ul>
            {p.concentration.flags.length ? (
              p.concentration.flags.map((f) => (
                <p key={f} className="flex items-start gap-2 rounded-xl bg-warning-soft px-3 py-2 text-[13px] text-warning">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>{f}</span>
                </p>
              ))
            ) : (
              <p className="text-[13px] text-ink-3">No position is above your thresholds.</p>
            )}
            <Note kind="assumption">A diversified fund counts as one position here. Thresholds are rules of thumb you can change in Settings, not limits set by a regulator.</Note>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Fees" description="Estimated yearly cost at today's values." />
          <CardBody className="grid grid-cols-2 gap-5">
            <Stat label="Total a year" value={<span className="tabular">{formatGBP(p.fees.totalAnnualCost)}</span>} sub={`${p.fees.totalPct.toFixed(2)}% of holdings`} />
            <Stat label="Average fund charge" value={`${p.fees.weightedOcfPct.toFixed(2)}%`} sub="Value-weighted OCF" />
            <Stat label="Fund charges" value={<span className="tabular">{formatGBP(p.fees.annualFundCost)}</span>} />
            <Stat label="Platform charges" value={<span className="tabular">{formatGBP(p.fees.annualPlatformCost)}</span>} />
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Contributions" description="Net money paid in each month, last 12 months." />
          <CardBody>
            <BarsChart
              label="Net contributions by month"
              xKey="month"
              xLabel="Month"
              data={p.contributions.map((c) => ({ month: formatMonth(c.month), amount: c.amount }))}
              series={[{ key: "amount", label: "Net contributions", slot: 1 }]}
            />
          </CardBody>
        </Card>
      </div>

      {p.accounts.map(({ account, value, holdings, gain: g, bookCost: bc }) => (
        <Card key={account.id} className="mt-4">
          <CardHeader
            title={account.name}
            description={
              <>
                {ACCOUNT_TYPES[account.type].label}
                {account.provider ? ` · ${account.provider}` : ""} · entered manually
                {accountClass(account) === "pension" ? "" : ""}
              </>
            }
            action={
              <span className="flex items-center gap-2">
                <span className="tabular text-[15px] font-semibold">{formatGBP(value)}</span>
                <EntityDialog table="accounts" fields={accountFields(types)} record={account} title="Edit account" />
              </span>
            }
          />
          {holdings.length === 0 ? (
            <p className="px-5 pb-5 pt-3 text-sm text-ink-3">No holdings recorded. The value above is the balance entered on the account.</p>
          ) : (
            <TableWrap label={`Holdings in ${account.name}`} className="mt-2">
              <thead>
                <tr>
                  <Th>Holding</Th>
                  <Th numeric>Units</Th>
                  <Th numeric>Price</Th>
                  <Th numeric>Value</Th>
                  <Th numeric>Gain</Th>
                  <Th numeric>OCF</Th>
                  <Th className="w-12">
                    <span className="sr-only">Edit</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {holdings.map((h) => {
                  const v = holdingValue(h);
                  const hg = v - h.book_cost;
                  return (
                    <tr key={h.id}>
                      <Td>
                        <span className="font-medium">{h.name}</span>
                        {h.symbol ? <span className="ml-2 text-ink-3">{h.symbol}</span> : null}
                        <span className="block text-[13px] text-ink-3">Priced {formatDate(h.price_date)}</span>
                      </Td>
                      <Td numeric>{h.units.toLocaleString("en-GB", { maximumFractionDigits: 4 })}</Td>
                      <Td numeric>{formatGBP2(h.price)}</Td>
                      <Td numeric>{formatGBP(v)}</Td>
                      <Td numeric>
                        <Delta value={hg} label={`${formatSignedGBP(hg)} (${formatSignedPct(safeDiv(hg, h.book_cost))})`} />
                      </Td>
                      <Td numeric>{h.ocf_pct.toFixed(2)}%</Td>
                      <Td>
                        <EntityDialog table="holdings" fields={hFields} record={h} title="Edit holding" />
                      </Td>
                    </tr>
                  );
                })}
                <tr>
                  <Td className="text-ink-3">Cash and unallocated balance</Td>
                  <Td />
                  <Td />
                  <Td numeric>{formatGBP(account.balance)}</Td>
                  <Td numeric className="text-ink-3">
                    {bc > 0 ? formatSignedGBP(g) : ""}
                  </Td>
                  <Td />
                  <Td />
                </tr>
              </tbody>
            </TableWrap>
          )}
        </Card>
      ))}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Realised gains" description="From recorded sales, using average cost." />
          {p.realised.length === 0 ? (
            <p className="px-5 pb-5 pt-3 text-sm text-ink-3">No sales recorded.</p>
          ) : (
            <TableWrap label="Realised gains" className="mt-2">
              <thead>
                <tr>
                  <Th>Date</Th>
                  <Th>Holding</Th>
                  <Th numeric>Proceeds</Th>
                  <Th numeric>Gain</Th>
                </tr>
              </thead>
              <tbody>
                {p.realised.map((r, i) => (
                  <tr key={i}>
                    <Td>{formatDate(r.date)}</Td>
                    <Td>{hName.get(r.holding_id) ?? "Removed holding"}</Td>
                    <Td numeric>{formatGBP(r.proceeds)}</Td>
                    <Td numeric>{formatSignedGBP(r.gain)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
          <CardBody>
            <Note kind="warning">A management figure, not a Capital Gains Tax calculation: HMRC&apos;s same-day and 30-day matching rules are not applied.</Note>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Dividends and fees paid" description="By calendar year, from recorded transactions." />
          <CardBody>
            {p.dividendsByYear.length + p.feesPaidByYear.length === 0 ? (
              <p className="text-sm text-ink-3">None recorded.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {[...new Set([...p.dividendsByYear, ...p.feesPaidByYear].map((x) => x.year))].sort().map((year) => (
                  <li key={year} className="flex items-center justify-between gap-3">
                    <span className="text-ink-2">{year}</span>
                    <span className="tabular">
                      {formatGBP2(p.dividendsByYear.find((d) => d.year === year)?.amount ?? 0)} dividends
                      <span className="text-ink-3"> · {formatGBP2(p.feesPaidByYear.find((d) => d.year === year)?.amount ?? 0)} fees</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Recent transactions" description="The latest 25. Contributions, buys, sells, dividends and fees." />
        {txs.length === 0 ? (
          <p className="px-5 pb-5 pt-3 text-sm text-ink-3">No transactions recorded.</p>
        ) : (
          <TableWrap label="Investment transactions" className="mt-2">
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Type</Th>
                <Th>Account</Th>
                <Th>Holding</Th>
                <Th numeric>Amount</Th>
                <Th className="w-12">
                  <span className="sr-only">Edit</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {txs.slice(0, 25).map((t) => (
                <tr key={t.id}>
                  <Td>{formatDate(t.date)}</Td>
                  <Td>
                    <Badge>{TX_LABEL[t.type]}</Badge>
                  </Td>
                  <Td className="text-ink-2">{aName.get(t.account_id)}</Td>
                  <Td className="text-ink-2">{t.holding_id ? hName.get(t.holding_id) : "—"}</Td>
                  <Td numeric>{formatGBP2(t.amount)}</Td>
                  <Td>
                    <EntityDialog table="investment_transactions" fields={tFields} record={t} title="Edit transaction" />
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
    </>
  );
}

function TriggerButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  // Receives Radix's trigger props via asChild, so it must forward them.
  return (
    <button
      type="button"
      {...props}
      className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-line bg-surface-2 px-4 text-sm font-medium text-ink transition-colors hover:bg-line"
    >
      {children}
    </button>
  );
}
