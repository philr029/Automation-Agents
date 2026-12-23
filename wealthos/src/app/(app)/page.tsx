import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, Wallet } from "lucide-react";
import { Donut, LinesChart } from "@/components/charts";
import { DashboardGrid, type Widget } from "@/components/dashboard-grid";
import { Badge, buttonVariants, Card, CardBody, CardHeader, Delta, EmptyState, Note, PageHeader, Progress, Stat } from "@/components/ui";
import { formatDate, formatMonth, formatMonthLong } from "@/lib/dates";
import { buildOverview } from "@/lib/insights";
import { formatGBP, formatPct, formatSignedGBP, formatSignedPct } from "@/lib/money";
import { getPageData } from "@/lib/page-data";

export const metadata: Metadata = { title: "Overview" };

const GOAL_STATUS = {
  done: { label: "Reached", tone: "positive" },
  on_track: { label: "On track", tone: "positive" },
  behind: { label: "Behind", tone: "warning" },
  no_deadline: { label: "No deadline", tone: "neutral" },
  no_plan: { label: "No contributions", tone: "warning" },
} as const;

export default async function OverviewPage() {
  const { data, now } = await getPageData();
  const o = buildOverview(data, now);
  const name = data.settings.display_name;

  if (!o.hasData) {
    return (
      <>
        <PageHeader title="Overview" description="Your financial command centre." />
        <Card>
          <EmptyState
            icon={<Wallet />}
            title="Start by adding an account"
            body="Add your bank accounts, ISAs, pensions and debts. Everything on this page is calculated from what you enter."
            action={
              <Link href="/net-worth" className={buttonVariants({ variant: "primary" })}>
                Add accounts
              </Link>
            }
          />
        </Card>
      </>
    );
  }

  const cover = o.emergency.coverMonths;
  const last = o.projection.years[o.projection.years.length - 1];
  const widgets: Widget[] = [
    {
      key: "net_worth",
      title: "Net worth",
      wide: true,
      node: (
        <Card>
          <CardBody className="flex flex-wrap items-end justify-between gap-6">
            <Stat
              size="lg"
              label="Net worth"
              value={<span className="tabular">{formatGBP(o.totals.netWorth)}</span>}
              sub={
                o.netWorthChange ? (
                  <Delta value={o.netWorthChange.amount} label={`${formatSignedGBP(o.netWorthChange.amount)} (${formatSignedPct(o.netWorthChange.pct)}) since ${formatDate(o.netWorthChange.since)}`} />
                ) : (
                  "Record a snapshot on the Net Worth page to track change over time."
                )
              }
            />
            <div className="flex gap-8">
              <Stat label="Assets" value={<span className="tabular">{formatGBP(o.totals.assets)}</span>} />
              <Stat label="Liabilities" value={<span className="tabular">{formatGBP(o.totals.liabilities)}</span>} />
            </div>
          </CardBody>
        </Card>
      ),
    },
    {
      key: "breakdown",
      title: "Where it is held",
      node: (
        <Card className="h-full">
          <CardHeader title="Where it is held" description="Current value by type of account." />
          <CardBody className="grid grid-cols-2 gap-5">
            <Stat label="Cash" value={<span className="tabular">{formatGBP(o.totals.cash)}</span>} />
            <Stat label="Investments" value={<span className="tabular">{formatGBP(o.totals.investments)}</span>} />
            <Stat label="Pensions" value={<span className="tabular">{formatGBP(o.totals.pensions)}</span>} />
            <Stat label="Liabilities" value={<span className="tabular">{formatGBP(o.totals.liabilities)}</span>} />
          </CardBody>
        </Card>
      ),
    },
    {
      key: "cash_flow",
      title: "Income and spending",
      node: (
        <Card className="h-full">
          <CardHeader title="Income and spending" description={`${formatMonthLong(o.month.key)} so far, with 3-month averages.`} />
          <CardBody className="grid grid-cols-2 gap-5">
            <Stat label="Income this month" value={<span className="tabular">{formatGBP(o.month.income)}</span>} sub={`Average ${formatGBP(o.average.income)}`} />
            <Stat label="Spent this month" value={<span className="tabular">{formatGBP(o.month.spending)}</span>} sub={`Average ${formatGBP(o.average.spending)}`} />
            <Stat label="Savings rate" value={o.average.months ? formatPct(o.average.savingsRate, 0) : "—"} sub="Share of income not spent" />
            <Stat label="Invested each month" value={<span className="tabular">{formatGBP(o.monthlyContributions)}</span>} sub="3-month average" />
            <div className="col-span-2">
              <div className="mb-1.5 flex items-baseline justify-between text-[13px]">
                <span className="text-ink-3">Emergency fund</span>
                <span className="text-ink">{cover == null ? "Add spending to measure" : `${cover.toFixed(1)} of ${o.emergency.targetMonths} months covered`}</span>
              </div>
              <Progress value={cover == null ? 0 : cover / Math.max(1, o.emergency.targetMonths)} label="Emergency fund cover" tone={cover != null && cover >= o.emergency.targetMonths ? "positive" : "accent"} />
            </div>
          </CardBody>
        </Card>
      ),
    },
    {
      key: "investments",
      title: "Investment gains",
      node: (
        <Card className="h-full">
          <CardHeader title="Investment gains" description="Against what you paid (book cost)." action={<Link href="/investments" className="text-[13px] text-accent">Details</Link>} />
          <CardBody className="grid grid-cols-2 gap-5">
            <Stat
              label="Unrealised gain"
              value={<span className="tabular">{formatSignedGBP(o.gains.unrealised)}</span>}
              sub={<Delta value={o.gains.unrealised} label={formatSignedPct(o.gains.unrealisedPct)} />}
            />
            <Stat label="Realised gain" value={<span className="tabular">{formatSignedGBP(o.gains.realised)}</span>} sub="From recorded sales" />
            <Stat label={`Dividends ${data.settings.tax_year}`} value={<span className="tabular">{formatGBP(o.gains.dividendsThisTaxYear)}</span>} />
            <Stat label="Book cost" value={<span className="tabular">{formatGBP(o.gains.bookCost)}</span>} />
          </CardBody>
        </Card>
      ),
    },
    {
      key: "allocation",
      title: "Asset mix",
      node: (
        <Card className="h-full">
          <CardHeader title="Asset mix" description="Share of total assets." />
          <CardBody>
            <Donut slices={o.allocation} label="Assets by type" centre={{ value: formatGBP(o.totals.assets), caption: "assets" }} />
          </CardBody>
        </Card>
      ),
    },
    {
      key: "history",
      title: "Net worth over time",
      wide: true,
      node: (
        <Card>
          <CardHeader title="Net worth over time" description="From your recorded snapshots." action={<Link href="/net-worth" className="text-[13px] text-accent">Details</Link>} />
          <CardBody>
            {o.history.length >= 2 ? (
              <LinesChart
                area
                label="Net worth over time"
                xKey="month"
                xLabel="Month"
                data={o.history.map((h) => ({ month: formatMonth(h.date), netWorth: h.netWorth }))}
                series={[{ key: "netWorth", label: "Net worth", slot: 1 }]}
              />
            ) : (
              <p className="py-8 text-center text-sm text-ink-3">Two or more snapshots are needed to draw a trend.</p>
            )}
          </CardBody>
        </Card>
      ),
    },
    {
      key: "projection",
      title: "Projected wealth",
      wide: true,
      node: (
        <Card>
          <CardHeader
            title="Projected wealth"
            description={`Investments and pensions over ${o.projection.input.years} years.`}
            action={<Link href="/simulator" className="text-[13px] text-accent">Open simulator</Link>}
          />
          <CardBody className="space-y-4">
            <LinesChart
              label="Projected investments and pensions"
              xKey="x"
              xLabel={o.age != null ? "Age" : "Year"}
              data={o.projection.years.map((y) => ({ x: y.age ?? y.year, balance: y.balance, real: y.realBalance }))}
              series={[
                { key: "balance", label: "Projected value", slot: 1 },
                { key: "real", label: "In today's money", slot: 2, dashed: true },
              ]}
            />
            <Note kind="projection">
              Assumes {formatGBP(o.projection.input.contribution)} a month, {o.projection.input.annualReturnPct}% yearly growth and {o.projection.input.inflationPct}% inflation, giving{" "}
              {last ? formatGBP(last.realBalance) : "—"} in today&apos;s money. Returns are not guaranteed and the real outcome will differ.
            </Note>
          </CardBody>
        </Card>
      ),
    },
    {
      key: "goals",
      title: "Goals",
      node: (
        <Card className="h-full">
          <CardHeader title="Goals" action={<Link href="/goals" className="text-[13px] text-accent">All goals</Link>} />
          <CardBody>
            {o.goals.length === 0 ? (
              <p className="py-4 text-sm text-ink-3">No goals yet.</p>
            ) : (
              <ul className="space-y-4">
                {o.goals.slice(0, 5).map((g) => (
                  <li key={g.goal.id}>
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate font-medium">{g.goal.name}</span>
                      <Badge tone={GOAL_STATUS[g.status].tone}>{GOAL_STATUS[g.status].label}</Badge>
                    </div>
                    <Progress value={g.progress} label={`${g.goal.name} progress`} tone={g.status === "done" ? "positive" : "accent"} />
                    <div className="tabular mt-1 text-[13px] text-ink-3">
                      {formatGBP(g.current)} of {formatGBP(g.goal.target_amount)} · {formatPct(g.progress, 0)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      ),
    },
    {
      key: "upcoming",
      title: "Next 30 days",
      node: (
        <Card className="h-full">
          <CardHeader title="Next 30 days" description="Scheduled income, bills and renewals." />
          <CardBody>
            {o.upcoming.length === 0 ? (
              <EmptyState icon={<CalendarClock />} title="Nothing scheduled" body="Add recurring items on the Budget page to see what is coming up." />
            ) : (
              <ul className="divide-y divide-line">
                {o.upcoming.slice(0, 8).map((u, i) => (
                  <li key={`${u.name}-${u.date}-${i}`} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate">{u.name}</span>
                      <span className="text-[13px] text-ink-3">{formatDate(u.date)}</span>
                    </span>
                    <span className="tabular shrink-0">{u.kind === "income" ? `+${formatGBP(u.amount)}` : formatGBP(u.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      ),
    },
  ];

  return (
    <>
      <PageHeader title={name ? `Good to see you, ${name}` : "Overview"} description={`Your position on ${formatDate(o.today)}.`} />
      <DashboardGrid widgets={widgets} order={data.settings.dashboard_order} hidden={data.settings.dashboard_hidden} />
    </>
  );
}
