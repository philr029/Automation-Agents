/**
 * Scheduled jobs. Each job is a function of (store, now) that returns a short
 * log. Jobs only read data and write snapshots or in-app notifications: none
 * of them moves money or contacts a financial provider.
 */

import { TABLES, type TableName } from "../data/schema";
import type { Store } from "../data/store";
import { addDays, formatDate, formatMonthLong, lastMonthKeys, monthKey, nextOccurrence, taxYearBounds, todayISO } from "../dates";
import { monthTotals } from "../finance/budget";
import { accountClass, buildBudget, buildOverview, loadDataset } from "../insights";
import { formatGBP, formatPct, formatSignedGBP, sum } from "../money";
import { writeSnapshot } from "../snapshot";
import { isaUsage } from "../uk/tax";
import { getTaxYear } from "../uk/tax-years";

export interface JobDef {
  key: string;
  name: string;
  description: string;
  /** Human description of the schedule; the cron expressions live in vercel.json. */
  schedule: string;
  cron: string;
  /** One run is allowed per period: this is the duplicate-execution guard. */
  periodKey: (now: Date) => string;
  run: (store: Store, now: Date) => Promise<string>;
}

const day = (now: Date) => todayISO(now);
const month = (now: Date) => monthKey(todayISO(now));
/** ISO-8601 week, e.g. 2026-W51. */
export function isoWeek(now: Date): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dow);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  return `${d.getUTCFullYear()}-W${String(Math.ceil(((d.getTime() - yearStart) / 86_400_000 + 1) / 7)).padStart(2, "0")}`;
}

/** Creates a notification unless one with the same key already exists. Returns true when created. */
export async function notify(store: Store, n: { kind: string; title: string; body: string; href?: string; dedupe_key: string }): Promise<boolean> {
  const existing = await store.list("notifications", { where: { dedupe_key: n.dedupe_key }, limit: 1 });
  if (existing.length > 0) return false;
  await store.insert("notifications", { ...n, href: n.href ?? "", read: false });
  return true;
}

export const JOBS: JobDef[] = [
  {
    key: "daily_dashboard",
    name: "Daily dashboard update",
    description: "Records today's net worth snapshot and rolls recurring dates forward so the dashboard stays current.",
    schedule: "Every day at 05:10 UTC",
    cron: "10 5 * * *",
    periodKey: day,
    async run(store, now) {
      const today = todayISO(now);
      let rolled = 0;
      for (const r of await store.list("recurring_items")) {
        let next = r.next_date;
        for (let i = 0; next < today && i < 600; i++) next = nextOccurrence(next, r.frequency);
        if (next !== r.next_date) {
          await store.update("recurring_items", r.id, { next_date: next });
          rolled++;
        }
      }
      for (const s of await store.list("subscriptions")) {
        let next = s.next_renewal;
        for (let i = 0; next < today && i < 600; i++) next = nextOccurrence(next, s.frequency);
        if (next !== s.next_renewal) {
          await store.update("subscriptions", s.id, { next_renewal: next });
          rolled++;
        }
      }
      const created = await writeSnapshot(store, now);
      return `Snapshot ${created ? "recorded" : "refreshed"} for ${today}. ${rolled} recurring date(s) rolled forward.`;
    },
  },
  {
    key: "weekly_spending",
    name: "Weekly spending summary",
    description: "Summarises the last seven days of spending against the week before.",
    schedule: "Mondays at 06:20 UTC",
    cron: "20 6 * * 1",
    periodKey: isoWeek,
    async run(store, now) {
      const today = todayISO(now);
      const txs = (await store.list("transactions", { orderBy: "date" })).filter((t) => t.type === "expense");
      const between = (from: string, to: string) => sum(txs.filter((t) => t.date > from && t.date <= to).map((t) => Math.abs(t.amount)));
      const week = between(addDays(today, -7), today);
      const prior = between(addDays(today, -14), addDays(today, -7));
      const diff = week - prior;
      await notify(store, {
        kind: "weekly_spending",
        title: `You spent ${formatGBP(week)} in the last 7 days`,
        body: prior > 0 ? `${formatSignedGBP(diff)} compared with the 7 days before (${formatGBP(prior)}).` : "No spending was recorded in the week before to compare with.",
        href: "/transactions",
        dedupe_key: `weekly_spending:${isoWeek(now)}`,
      });
      return `Week ${formatGBP(week)}, previous ${formatGBP(prior)}.`;
    },
  },
  {
    key: "monthly_report",
    name: "Monthly wealth report",
    description: "On the 1st, summarises the month just ended and links to the full report.",
    schedule: "1st of each month at 06:30 UTC",
    cron: "30 6 1 * *",
    periodKey: month,
    async run(store, now) {
      const d = await loadDataset(store);
      const o = buildOverview(d, now);
      const prev = lastMonthKeys(o.today, 2)[0];
      const t = monthTotals(d.transactions, [prev])[0];
      await notify(store, {
        kind: "monthly_report",
        title: `Your ${formatMonthLong(prev)} review is ready`,
        body: `Net worth ${formatGBP(o.totals.netWorth)}. In ${formatMonthLong(prev)}: income ${formatGBP(t.income)}, spending ${formatGBP(t.spending)}, savings rate ${formatPct(t.savingsRate, 0)}.`,
        href: "/reports",
        dedupe_key: `monthly_report:${prev}`,
      });
      return `Report notification for ${prev}.`;
    },
  },
  {
    key: "renewal_reminders",
    name: "Subscription renewal reminders",
    description: "Flags subscriptions that renew in the next seven days.",
    schedule: "Every day at 07:05 UTC",
    cron: "5 7 * * *",
    periodKey: day,
    async run(store, now) {
      const today = todayISO(now);
      const soon = (await store.list("subscriptions")).filter((s) => s.status === "active" && s.next_renewal >= today && s.next_renewal <= addDays(today, 7));
      let created = 0;
      for (const s of soon) {
        if (
          await notify(store, {
            kind: "renewal",
            title: `${s.name} renews on ${formatDate(s.next_renewal)}`,
            body: `${formatGBP(s.amount)} will be charged.${s.cancel_candidate ? " You marked this one as a possible cancellation." : ""}`,
            href: "/subscriptions",
            dedupe_key: `renewal:${s.id}:${s.next_renewal}`,
          })
        )
          created++;
      }
      return `${soon.length} renewal(s) in the next 7 days; ${created} new reminder(s).`;
    },
  },
  {
    key: "goal_review",
    name: "Goal review",
    description: "Once a month, flags goals that are behind schedule or have been reached.",
    schedule: "2nd of each month at 06:40 UTC",
    cron: "40 6 2 * *",
    periodKey: month,
    async run(store, now) {
      const o = buildOverview(await loadDataset(store), now);
      let n = 0;
      for (const g of o.goals) {
        if (g.status === "behind" && (await notify(store, { kind: "goal", title: `${g.goal.name} is behind schedule`, body: `Projected for ${g.projectedDate ? formatMonthLong(g.projectedDate) : "later than planned"}; the deadline is ${formatDate(g.goal.deadline)}. About ${formatGBP(g.requiredMonthly ?? 0)} a month would meet it. Projection only.`, href: "/goals", dedupe_key: `goal_behind:${g.goal.id}:${month(now)}` }))) n++;
        if (g.status === "done" && (await notify(store, { kind: "goal", title: `${g.goal.name} has reached its target`, body: `${formatGBP(g.current)} saved against a target of ${formatGBP(g.goal.target_amount)}.`, href: "/goals", dedupe_key: `goal_done:${g.goal.id}` }))) n++;
      }
      return `${o.goals.length} goal(s) reviewed; ${n} notification(s).`;
    },
  },
  {
    key: "contribution_reminders",
    name: "Contribution reminders",
    description: "Late in the month, reminds you if no investment contribution has been recorded, with your remaining ISA allowance.",
    schedule: "25th of each month at 07:15 UTC",
    cron: "15 7 25 * *",
    periodKey: month,
    async run(store, now) {
      const d = await loadDataset(store);
      const m = month(now);
      const ids = new Set(d.accounts.filter((a) => ["investment", "pension"].includes(accountClass(a))).map((a) => a.id));
      if (ids.size === 0) return "No investment accounts; nothing to remind.";
      const paid = sum(d.investmentTxs.filter((t) => t.type === "contribution" && ids.has(t.account_id) && monthKey(t.date) === m).map((t) => t.amount));
      if (paid > 0) return `${formatGBP(paid)} already contributed in ${m}; no reminder.`;
      const rules = getTaxYear(d.settings.tax_year);
      const isa = isaUsage(d.investmentTxs, d.accounts, rules).overall;
      await notify(store, {
        kind: "contribution",
        title: `No investment contribution recorded for ${formatMonthLong(m)}`,
        body: `If you have paid in, record it under Investments. ISA allowance left for ${rules.taxYear}: ${formatGBP(isa.remaining)} (tax year ends ${formatDate(taxYearBounds(rules.taxYear).end)}).`,
        href: "/investments",
        dedupe_key: `contribution:${m}`,
      });
      return "Reminder created.";
    },
  },
  {
    key: "backup_check",
    name: "Backup check",
    description: "Reads every table and confirms a complete export can be produced. Database backups themselves are taken by the database host (see docs/DEPLOYMENT.md).",
    schedule: "Sundays at 04:30 UTC",
    cron: "30 4 * * 0",
    periodKey: isoWeek,
    async run(store) {
      const counts: string[] = [];
      let total = 0;
      for (const table of Object.keys(TABLES) as TableName[]) {
        const n = (await store.list(table, { limit: 100_000 })).length;
        total += n;
        if (n) counts.push(`${table}=${n}`);
      }
      return `Export readable: ${total} rows (${counts.join(", ") || "empty"}).`;
    },
  },
  {
    key: "health_check",
    name: "Health monitoring",
    description: "Checks the data store responds and that the daily update has run recently; raises a notification if not.",
    schedule: "Every day at 12:00 UTC",
    cron: "0 12 * * *",
    periodKey: day,
    async run(store, now) {
      await store.getSettings();
      const runs = await store.list("job_runs", { where: { job_key: "daily_dashboard" }, orderBy: "started_at", limit: 5 });
      const lastOk = runs.find((r) => r.status === "succeeded");
      const hours = lastOk ? (now.getTime() - new Date(lastOk.started_at).getTime()) / 3_600_000 : Infinity;
      if (hours > 48) {
        await notify(store, { kind: "health", title: "The daily update has not run for over 48 hours", body: "Check the scheduler configuration and the run history on the Automations screen.", href: "/automations", dedupe_key: `health_stale:${day(now)}` });
        return lastOk ? `Daily update last succeeded ${Math.round(hours)}h ago: stale.` : "Daily update has never succeeded: check the scheduler.";
      }
      const b = buildBudget(await loadDataset(store), now);
      return `Store reachable. Daily update succeeded ${Math.round(hours)}h ago. ${b.subscriptions.activeCount} active subscriptions tracked.`;
    },
  },
];

export const getJob = (key: string): JobDef | undefined => JOBS.find((j) => j.key === key);
