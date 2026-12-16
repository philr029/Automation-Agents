import type { Metadata } from "next";
import { Camera, Scale } from "lucide-react";
import { recordSnapshot } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { Donut, LinesChart } from "@/components/charts";
import { EntityDialog } from "@/components/entity-form";
import { Badge, Card, CardBody, CardHeader, Delta, EmptyState, PageHeader, Stat, TableWrap, Td, Th } from "@/components/ui";
import { ACCOUNT_TYPES, type AccountClass } from "@/lib/data/schema";
import { formatMonth } from "@/lib/dates";
import { accountFields } from "@/lib/fields";
import { accountClass, accountValue, buildOverview } from "@/lib/insights";
import { formatGBP, formatSignedGBP, formatSignedPct, sum } from "@/lib/money";
import { getPageData } from "@/lib/page-data";

export const metadata: Metadata = { title: "Net Worth" };

const GROUPS: { cls: AccountClass; title: string }[] = [
  { cls: "cash", title: "Cash" },
  { cls: "investment", title: "Investments" },
  { cls: "pension", title: "Pensions" },
  { cls: "other_asset", title: "Other assets" },
  { cls: "liability", title: "Liabilities" },
];

export default async function NetWorthPage() {
  const { data, now } = await getPageData();
  const o = buildOverview(data, now);
  const fields = accountFields();
  return (
    <>
      <PageHeader
        title="Net Worth"
        description="Everything you own minus everything you owe. Balances are entered by you; nothing is fetched from a bank."
        actions={
          <>
            <ActionButton action={recordSnapshot} variant="secondary" pendingLabel="Recording…">
              <Camera />
              Record snapshot
            </ActionButton>
            <EntityDialog table="accounts" fields={fields} title="Add account" />
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardBody className="flex flex-wrap items-end justify-between gap-6">
            <Stat
              size="lg"
              label="Net worth"
              value={<span className="tabular">{formatGBP(o.totals.netWorth)}</span>}
              sub={o.netWorthChange ? <Delta value={o.netWorthChange.amount} label={`${formatSignedGBP(o.netWorthChange.amount)} (${formatSignedPct(o.netWorthChange.pct)}) in the last year`} /> : undefined}
            />
            <div className="flex gap-8">
              <Stat label="Assets" value={<span className="tabular">{formatGBP(o.totals.assets)}</span>} />
              <Stat label="Liabilities" value={<span className="tabular">{formatGBP(o.totals.liabilities)}</span>} />
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Asset mix" />
          <CardBody>
            <Donut slices={o.allocation} label="Assets by type" />
          </CardBody>
        </Card>
        <Card className="lg:col-span-3">
          <CardHeader title="History" description="One point per recorded snapshot. The daily job records one automatically; you can also record one now." />
          <CardBody>
            {o.history.length >= 2 ? (
              <LinesChart
                label="Net worth, assets and liabilities over time"
                xKey="month"
                xLabel="Month"
                data={o.history.map((h) => ({ month: formatMonth(h.date), netWorth: h.netWorth, assets: h.assets, liabilities: h.liabilities }))}
                series={[
                  { key: "netWorth", label: "Net worth", slot: 1 },
                  { key: "assets", label: "Assets", slot: 2 },
                  { key: "liabilities", label: "Liabilities", slot: 3 },
                ]}
              />
            ) : (
              <p className="py-8 text-center text-sm text-ink-3">Record at least two snapshots to see a trend.</p>
            )}
          </CardBody>
        </Card>
      </div>

      {data.accounts.length === 0 ? (
        <Card className="mt-4">
          <EmptyState icon={<Scale />} title="No accounts yet" body="Add each account you hold, with its current balance. Debts are entered as the amount owed." />
        </Card>
      ) : (
        GROUPS.map(({ cls, title }) => {
          const rows = data.accounts.filter((a) => accountClass(a) === cls);
          if (rows.length === 0) return null;
          const total = sum(rows.filter((a) => !a.archived && a.include_in_net_worth).map((a) => accountValue(a, data.holdings)));
          return (
            <Card key={cls} className="mt-4">
              <CardHeader title={title} action={<span className="tabular text-[15px] font-semibold">{formatGBP(total)}</span>} />
              <TableWrap label={`${title} accounts`} className="mt-2">
                <thead>
                  <tr>
                    <Th>Account</Th>
                    <Th>Type</Th>
                    <Th numeric>{cls === "liability" ? "Owed" : "Value"}</Th>
                    <Th className="w-12">
                      <span className="sr-only">Edit</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a) => (
                    <tr key={a.id}>
                      <Td>
                        <span className="font-medium">{a.name}</span>
                        {a.provider ? <span className="ml-2 text-ink-3">{a.provider}</span> : null}
                        {a.is_emergency_fund ? <Badge className="ml-2">Emergency fund</Badge> : null}
                        {a.archived ? <Badge className="ml-2">Archived</Badge> : null}
                        {!a.include_in_net_worth ? <Badge className="ml-2">Excluded</Badge> : null}
                      </Td>
                      <Td className="text-ink-2">{ACCOUNT_TYPES[a.type].label}</Td>
                      <Td numeric>{formatGBP(accountValue(a, data.holdings))}</Td>
                      <Td>
                        <EntityDialog table="accounts" fields={fields} record={a} title="Edit account" />
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </Card>
          );
        })
      )}
    </>
  );
}
