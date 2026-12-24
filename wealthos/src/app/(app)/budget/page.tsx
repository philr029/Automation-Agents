import type { Metadata } from "next";
import { CircleAlert, CircleCheck, Wallet } from "lucide-react";
import { BarsChart, LinesChart } from "@/components/charts";
import { EntityDialog } from "@/components/entity-form";
import { Badge, Card, CardBody, CardHeader, EmptyState, Note, PageHeader, Progress, Stat, TableWrap, Td, Th } from "@/components/ui";
import { FREQUENCY_LABELS, formatDate, formatMonth, formatMonthLong, toMonthly } from "@/lib/dates";
import { categoryFields, recurringFields } from "@/lib/fields";
import { cashFlowForecast, recurringMonthly } from "@/lib/finance/budget";
import { accountClass, accountValue, buildBudget } from "@/lib/insights";
import { formatGBP, formatPct, safeDiv, sum } from "@/lib/money";
import { getPageData } from "@/lib/page-data";

export const metadata: Metadata = { title: "Budget" };

export default async function BudgetPage() {
  const { data, now } = await getPageData();
  const b = buildBudget(data, now);
  const month = b.totals[b.totals.length - 1];
  const budgeted = b.categories.filter((c) => c.budget > 0);
  const totalBudget = sum(budgeted.map((c) => c.budget));
  const spentInBudgeted = sum(budgeted.map((c) => c.spent));
  const cash = sum(data.accounts.filter((a) => !a.archived && accountClass(a) === "cash" && !a.is_emergency_fund).map((a) => accountValue(a, data.holdings)));
  const forecast = cashFlowForecast(data.recurring, data.subscriptions, cash, b.today, 6, b.otherSpending);
  const catOpts = data.categories.map((c) => ({ value: c.id, label: c.name }));
  const rFields = recurringFields(catOpts, b.today);
  const catName = new Map(data.categories.map((c) => [c.id, c.name]));
  const income = recurringMonthly(data.recurring, "income");
  const committed = recurringMonthly(data.recurring, "expense") + b.subscriptions.monthly;

  return (
    <>
      <PageHeader
        title="Budget"
        description={`${formatMonthLong(b.current)}. Budgets by category, regular income and bills, and a cash flow forecast.`}
        actions={
          <>
            <EntityDialog table="categories" fields={categoryFields} title="Add category" />
            <EntityDialog table="recurring_items" fields={rFields} title="Add recurring item" trigger={<button type="button" className="inline-flex h-10 items-center rounded-full border border-line bg-surface-2 px-4 text-sm font-medium hover:bg-line">Add recurring item</button>} />
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="lg:col-span-2">
          <CardBody className="grid grid-cols-2 gap-6 lg:grid-cols-4">
            <Stat label="Income this month" value={<span className="tabular">{formatGBP(month.income)}</span>} />
            <Stat label="Spent this month" value={<span className="tabular">{formatGBP(month.spending)}</span>} sub={totalBudget > 0 ? `${formatGBP(Math.max(0, totalBudget - spentInBudgeted))} of budgets left` : "No budgets set"} />
            <Stat label="Regular income" value={<span className="tabular">{formatGBP(income)}</span>} sub="A month, from recurring items" />
            <Stat label="Committed spending" value={<span className="tabular">{formatGBP(committed)}</span>} sub={`${formatPct(safeDiv(committed, income), 0)} of regular income`} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Category budgets" description="Spending this month against each monthly budget." />
          {b.categories.length === 0 ? (
            <EmptyState icon={<Wallet />} title="No categories yet" body="Add spending categories and give each a monthly budget." />
          ) : (
            <CardBody>
              <ul className="space-y-4">
                {b.categories.map((c) => {
                  const full = data.categories.find((x) => x.id === c.category.id)!;
                  return (
                    <li key={c.category.id}>
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-medium">{c.category.name}</span>
                          {c.category.group === "essential" ? <Badge>Essential</Badge> : null}
                          {c.status === "over" ? (
                            <Badge tone="negative">
                              <CircleAlert className="size-3" aria-hidden />
                              Over
                            </Badge>
                          ) : c.status === "near" ? (
                            <Badge tone="warning">
                              <CircleAlert className="size-3" aria-hidden />
                              Nearly used
                            </Badge>
                          ) : c.status === "ok" ? (
                            <Badge tone="positive">
                              <CircleCheck className="size-3" aria-hidden />
                              On track
                            </Badge>
                          ) : null}
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          <span className="tabular text-[13px] text-ink-3">
                            {formatGBP(c.spent)}
                            {c.budget > 0 ? ` of ${formatGBP(c.budget)}` : ""}
                          </span>
                          <EntityDialog table="categories" fields={categoryFields} record={full} title="Edit category" />
                        </span>
                      </div>
                      {c.budget > 0 ? <Progress value={c.used} label={`${c.category.name} budget used`} tone={c.status === "over" ? "negative" : c.status === "near" ? "warning" : "accent"} /> : null}
                    </li>
                  );
                })}
              </ul>
            </CardBody>
          )}
        </Card>

        <Card>
          <CardHeader title="Income and spending" description="Last 12 months, from your transactions." />
          <CardBody>
            <BarsChart
              label="Monthly income and spending"
              xKey="month"
              xLabel="Month"
              data={b.totals.map((t) => ({ month: formatMonth(t.month), income: t.income, spending: t.spending }))}
              series={[
                { key: "income", label: "Income", slot: 1 },
                { key: "spending", label: "Spending", slot: 2 },
              ]}
            />
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Cash flow forecast" description="Next 6 months: everyday cash after scheduled income, bills, subscriptions and other spending." />
          <CardBody className="space-y-4">
            <LinesChart
              area
              label="Forecast cash balance"
              xKey="month"
              xLabel="Month"
              data={forecast.map((f) => ({ month: formatMonth(f.month), balance: f.closingBalance }))}
              series={[{ key: "balance", label: "Forecast cash balance", slot: 1 }]}
              height={220}
            />
            <TableWrap label="Cash flow forecast by month">
              <thead>
                <tr>
                  <Th>Month</Th>
                  <Th numeric>Income</Th>
                  <Th numeric>Bills and subscriptions</Th>
                  <Th numeric>Other spending</Th>
                  <Th numeric>Net</Th>
                  <Th numeric>Closing cash</Th>
                </tr>
              </thead>
              <tbody>
                {forecast.map((f) => (
                  <tr key={f.month}>
                    <Td>{formatMonthLong(f.month)}</Td>
                    <Td numeric>{formatGBP(f.income)}</Td>
                    <Td numeric>{formatGBP(f.committed)}</Td>
                    <Td numeric>{formatGBP(f.discretionary)}</Td>
                    <Td numeric>{f.net < 0 ? `−${formatGBP(-f.net)}` : formatGBP(f.net)}</Td>
                    <Td numeric>{formatGBP(f.closingBalance)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            <Note kind="projection">
              Starts from {formatGBP(cash)} of everyday cash (emergency fund excluded). &quot;Other spending&quot; of {formatGBP(b.otherSpending)} a month is your recent average spending not covered by a recurring item, carried forward unchanged. A schedule-based projection, not a prediction.
            </Note>
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Recurring income and bills" description="Salary, rent, utilities and other regular payments. Subscriptions have their own page." />
        {data.recurring.length === 0 ? (
          <p className="px-5 pb-5 pt-3 text-sm text-ink-3">Nothing recurring yet. Add your salary and regular bills to power the forecast.</p>
        ) : (
          <TableWrap label="Recurring items" className="mt-2">
            <thead>
              <tr>
                <Th>Item</Th>
                <Th>Category</Th>
                <Th>How often</Th>
                <Th>Next</Th>
                <Th numeric>Amount</Th>
                <Th numeric>A month</Th>
                <Th className="w-12">
                  <span className="sr-only">Edit</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {data.recurring.map((r) => (
                <tr key={r.id} className={r.active ? "" : "opacity-55"}>
                  <Td>
                    <span className="font-medium">{r.name}</span>
                    <Badge className="ml-2" tone={r.kind === "income" ? "positive" : "neutral"}>
                      {r.is_salary ? "Salary" : r.kind === "income" ? "Income" : "Bill"}
                    </Badge>
                    {!r.active ? <Badge className="ml-2">Paused</Badge> : null}
                  </Td>
                  <Td className="text-ink-2">{r.category_id ? (catName.get(r.category_id) ?? "—") : "—"}</Td>
                  <Td className="text-ink-2">{FREQUENCY_LABELS[r.frequency]}</Td>
                  <Td>{formatDate(r.next_date)}</Td>
                  <Td numeric>{formatGBP(r.amount)}</Td>
                  <Td numeric>{formatGBP(toMonthly(r.amount, r.frequency))}</Td>
                  <Td>
                    <EntityDialog table="recurring_items" fields={rFields} record={r} title="Edit recurring item" />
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
