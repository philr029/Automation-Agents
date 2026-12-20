import type { Metadata } from "next";
import { Target } from "lucide-react";
import { EntityDialog } from "@/components/entity-form";
import { Badge, Card, CardBody, EmptyState, Note, PageHeader, Progress, Stat } from "@/components/ui";
import { GOAL_KINDS } from "@/lib/data/schema";
import { formatDate, formatMonthLong, todayISO } from "@/lib/dates";
import { goalFields } from "@/lib/fields";
import { goalProgress } from "@/lib/insights";
import { formatGBP, formatPct, sum } from "@/lib/money";
import { getPageData } from "@/lib/page-data";

export const metadata: Metadata = { title: "Financial Goals" };

const STATUS = {
  done: { label: "Reached", tone: "positive" },
  on_track: { label: "On track", tone: "positive" },
  behind: { label: "Behind schedule", tone: "warning" },
  no_deadline: { label: "No deadline", tone: "neutral" },
  no_plan: { label: "No contributions planned", tone: "warning" },
} as const;

export default async function GoalsPage() {
  const { data, now } = await getPageData();
  const today = todayISO(now);
  const accounts = data.accounts.filter((a) => !a.archived).map((a) => ({ value: a.id, label: a.name }));
  const fields = goalFields(accounts);
  const goals = data.goals.map((g) => goalProgress(g, data, today));
  const aName = new Map(data.accounts.map((a) => [a.id, a.name]));
  return (
    <>
      <PageHeader title="Financial Goals" description="What you are saving for, how far along you are, and when each goal is projected to be reached." actions={<EntityDialog table="goals" fields={fields} title="Add goal" />} />
      {goals.length === 0 ? (
        <Card>
          <EmptyState icon={<Target />} title="No goals yet" body="Add a goal such as an emergency fund, a first car, a property deposit or a holiday, with a target and a monthly saving." />
        </Card>
      ) : (
        <>
          <Card className="mb-4">
            <CardBody className="grid grid-cols-2 gap-6 lg:grid-cols-4">
              <Stat label="Goals" value={goals.length} sub={`${goals.filter((g) => g.status === "done").length} reached`} />
              <Stat label="Saved towards goals" value={<span className="tabular">{formatGBP(sum(goals.map((g) => Math.min(g.current, g.goal.target_amount))))}</span>} />
              <Stat label="Still to save" value={<span className="tabular">{formatGBP(sum(goals.map((g) => g.remaining)))}</span>} />
              <Stat label="Planned a month" value={<span className="tabular">{formatGBP(sum(goals.filter((g) => g.status !== "done").map((g) => g.goal.monthly_contribution)))}</span>} />
            </CardBody>
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            {goals.map((g) => {
              const st = STATUS[g.status];
              const short = g.requiredMonthly != null && g.requiredMonthly > g.goal.monthly_contribution + 0.5;
              return (
                <Card key={g.goal.id}>
                  <CardBody className="space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="truncate text-[17px] font-semibold tracking-tight">{g.goal.name}</h2>
                        <p className="text-[13px] text-ink-3">
                          {GOAL_KINDS[g.goal.kind]}
                          {g.goal.linked_account_id ? ` · follows ${aName.get(g.goal.linked_account_id) ?? "an account"}` : ""}
                        </p>
                      </div>
                      <span className="flex shrink-0 items-center gap-1">
                        <Badge tone={st.tone}>{st.label}</Badge>
                        <EntityDialog table="goals" fields={fields} record={g.goal} title="Edit goal" />
                      </span>
                    </div>
                    <div>
                      <div className="tabular mb-1.5 flex items-baseline justify-between">
                        <span className="text-2xl font-semibold tracking-tight">{formatGBP(g.current)}</span>
                        <span className="text-[13px] text-ink-3">
                          of {formatGBP(g.goal.target_amount)} · {formatPct(g.progress, 0)}
                        </span>
                      </div>
                      <Progress value={g.progress} label={`${g.goal.name} progress`} tone={g.status === "done" ? "positive" : "accent"} />
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                      <div>
                        <dt className="text-[13px] text-ink-3">Saving a month</dt>
                        <dd className="tabular">{formatGBP(g.goal.monthly_contribution)}</dd>
                      </div>
                      <div>
                        <dt className="text-[13px] text-ink-3">Deadline</dt>
                        <dd>{g.goal.deadline ? formatDate(g.goal.deadline) : "None set"}</dd>
                      </div>
                      <div>
                        <dt className="text-[13px] text-ink-3">Projected to reach</dt>
                        <dd>{g.status === "done" ? "Reached" : g.projectedDate ? formatMonthLong(g.projectedDate) : "Not at this rate"}</dd>
                      </div>
                      <div>
                        <dt className="text-[13px] text-ink-3">Needed a month for the deadline</dt>
                        <dd className="tabular">{g.requiredMonthly != null && g.status !== "done" ? formatGBP(Math.ceil(g.requiredMonthly)) : "—"}</dd>
                      </div>
                    </dl>
                    {g.status !== "done" && g.projectedDate ? (
                      <Note kind="projection">
                        Assumes {formatGBP(g.goal.monthly_contribution)} every month
                        {g.goal.expected_return_pct ? ` and ${g.goal.expected_return_pct}% yearly growth, which is not guaranteed` : " and no growth"}.
                        {short ? ` To meet the deadline you would need about ${formatGBP(Math.ceil(g.requiredMonthly! - g.goal.monthly_contribution))} more a month.` : ""}
                      </Note>
                    ) : null}
                  </CardBody>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
