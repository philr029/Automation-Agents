import type { Metadata } from "next";
import { Repeat, TriangleAlert } from "lucide-react";
import { Donut } from "@/components/charts";
import { EntityDialog } from "@/components/entity-form";
import { Badge, Card, CardBody, CardHeader, EmptyState, Note, PageHeader, Stat, TableWrap, Td, Th } from "@/components/ui";
import { SUBSCRIPTION_CATEGORIES } from "@/lib/data/schema";
import { daysBetween, FREQUENCY_LABELS, formatDate, toAnnual, toMonthly, todayISO } from "@/lib/dates";
import { subscriptionFields } from "@/lib/fields";
import { latestPriceChange, subscriptionFindings, subscriptionSummary } from "@/lib/finance/budget";
import { formatGBP, formatGBP2, safeDiv } from "@/lib/money";
import { getPageData } from "@/lib/page-data";

export const metadata: Metadata = { title: "Subscriptions" };

const FINDING = { low_value: "Low value", duplicate: "Possible overlap", price_rise: "Price rise", cancel_candidate: "Marked to cancel" } as const;
const cat = (k: string) => SUBSCRIPTION_CATEGORIES[k as keyof typeof SUBSCRIPTION_CATEGORIES] ?? k;

export default async function SubscriptionsPage() {
  const { data, now } = await getPageData();
  const today = todayISO(now);
  const s = subscriptionSummary(data.subscriptions);
  const findings = subscriptionFindings(data.subscriptions);
  const fields = subscriptionFields(today);
  const sorted = [...data.subscriptions].sort((a, b) => (a.status === b.status ? a.next_renewal.localeCompare(b.next_renewal) : a.status === "active" ? -1 : 1));
  return (
    <>
      <PageHeader title="Subscriptions" description="Every recurring service, what it costs a year, and which ones may not be earning their place." actions={<EntityDialog table="subscriptions" fields={fields} title="Add subscription" />} />
      {data.subscriptions.length === 0 ? (
        <Card>
          <EmptyState icon={<Repeat />} title="No subscriptions yet" body="Add AI tools, software, streaming, gaming, training and mobile contracts to see their true yearly cost." />
        </Card>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardBody className="grid grid-cols-2 gap-6">
                <Stat label="A month" value={<span className="tabular">{formatGBP2(s.monthly)}</span>} sub={`${s.activeCount} active`} />
                <Stat label="A year" value={<span className="tabular">{formatGBP(s.annual)}</span>} />
                <Stat label="Could save a year" value={<span className="tabular">{formatGBP(s.potentialAnnualSaving)}</span>} sub="If every one you marked were cancelled" />
                <Stat label="Things to review" value={findings.length} />
              </CardBody>
            </Card>
            <Card>
              <CardHeader title="Yearly cost by category" />
              <CardBody>
                <Donut slices={s.byCategory.map((c) => ({ label: cat(c.category), value: c.annual, weight: safeDiv(c.annual, s.annual) }))} label="Yearly subscription cost by category" />
              </CardBody>
            </Card>
          </div>

          {findings.length > 0 ? (
            <Card className="mt-4">
              <CardHeader title="Worth a look" description="Found by simple rules from your own ratings, price history and categories." />
              <CardBody className="space-y-3">
                <ul className="divide-y divide-line">
                  {findings.map((f, i) => (
                    <li key={i} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                      <span className="flex min-w-0 items-start gap-2">
                        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                        <span>
                          <Badge tone="warning" className="mr-2">
                            {FINDING[f.kind]}
                          </Badge>
                          {f.message}
                        </span>
                      </span>
                      <span className="tabular shrink-0 text-ink-2">{formatGBP(f.annualCost)} a year</span>
                    </li>
                  ))}
                </ul>
                <Note kind="fact">These are prompts to review, not recommendations to cancel. Nothing is cancelled for you.</Note>
              </CardBody>
            </Card>
          ) : null}

          <Card className="mt-4">
            <CardHeader title="All subscriptions" />
            <TableWrap label="Subscriptions" className="mt-2">
              <thead>
                <tr>
                  <Th>Service</Th>
                  <Th>Billed</Th>
                  <Th>Renews</Th>
                  <Th numeric>Price</Th>
                  <Th numeric>A year</Th>
                  <Th>Value</Th>
                  <Th className="w-12">
                    <span className="sr-only">Edit</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((sub) => {
                  const change = latestPriceChange(sub);
                  const days = daysBetween(today, sub.next_renewal);
                  return (
                    <tr key={sub.id} className={sub.status === "active" ? "" : "opacity-55"}>
                      <Td>
                        <span className="font-medium">{sub.name}</span>
                        <Badge className="ml-2">{cat(sub.category)}</Badge>
                        {sub.status !== "active" ? <Badge className="ml-2">{sub.status === "paused" ? "Paused" : "Cancelled"}</Badge> : null}
                        {sub.cancel_candidate && sub.status === "active" ? (
                          <Badge className="ml-2" tone="warning">
                            Considering cancelling
                          </Badge>
                        ) : null}
                        {change && change.changePct > 0 ? (
                          <span className="block text-[13px] text-ink-3">
                            Up from {formatGBP2(change.from)} on {formatDate(change.date)}
                          </span>
                        ) : null}
                      </Td>
                      <Td className="text-ink-2">{FREQUENCY_LABELS[sub.frequency]}</Td>
                      <Td className="whitespace-nowrap">
                        {formatDate(sub.next_renewal)}
                        {sub.status === "active" && days >= 0 && days <= 7 ? (
                          <Badge className="ml-2" tone="accent">
                            {days === 0 ? "Today" : `${days}d`}
                          </Badge>
                        ) : null}
                      </Td>
                      <Td numeric>{formatGBP2(sub.amount)}</Td>
                      <Td numeric>{formatGBP(toAnnual(sub.amount, sub.frequency))}</Td>
                      <Td className="whitespace-nowrap text-ink-2">{sub.value_rating ? `${sub.value_rating}/5` : "Not rated"}</Td>
                      <Td>
                        <EntityDialog table="subscriptions" fields={fields} record={sub} title="Edit subscription" />
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
            <p className="px-5 py-3 text-[13px] text-ink-3">Monthly equivalent of all active subscriptions: {formatGBP2(s.monthly)}. Weekly and yearly prices are converted ({formatGBP2(toMonthly(12, "annual"))} a month per £12 a year).</p>
          </Card>
        </>
      )}
    </>
  );
}
