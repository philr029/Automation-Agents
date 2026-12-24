import { getDb } from "@/db/client";
import { Badge, Card, Notice, PageHeader, Table, sourceLabel } from "@/components/ui";
import { executiveReport, type ExecMetric } from "@/reports/executive";
import { scopeFor } from "@/lib/scope";
import { can, requireUser } from "@/lib/session";

export const metadata = { title: "Executive Report" };
const UNIT: Record<ExecMetric["unit"], string> = { count: "", percent: "%", minutes: " min", hours: " h" };
const show = (m: ExecMetric, v: number | null) => (v == null ? "—" : `${v.toLocaleString("en-GB")}${UNIT[m.unit]}`);

export default async function Executive({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb();
  const days = [7, 30, 90, 365].includes(Number(sp.days)) ? Number(sp.days) : 30;
  const r = await executiveReport(db, { days, scope: await scopeFor(db, user) });
  return (
    <>
      <PageHeader title="Executive Report" description={`${r.from} to ${r.to} compared with the ${r.days} days before (${r.prevFrom} to ${r.prevTo}). UK calendar days. Every figure is counted from records in this system unless it is marked as an estimate.`}>
        {can(user, "export") && <a className="btn" href={`/api/export/executive?days=${days}`}>Export CSV</a>}
      </PageHeader>
      <form className="mb-4 flex flex-wrap items-end gap-2" method="get"><label><span className="label">Period</span>
        <select className="input" name="days" defaultValue={String(days)}>{[7, 30, 90, 365].map((d) => <option key={d} value={d}>Last {d} days</option>)}</select></label><button className="btn">Apply</button></form>
      {r.incomplete.map((t) => <Notice key={t} tone="warn" text={t} />)}
      <Table head={["Measure", "Basis", "This period", "Previous period", "Change"]}>
        {r.metrics.map((m) => { const d = m.current != null && m.previous != null ? Math.round((m.current - m.previous) * 10) / 10 : null, good = d == null || d === 0 || m.higherIsBetter == null ? undefined : (d > 0) === m.higherIsBetter; return (
          <tr key={m.key}><td className="td"><div className="font-medium">{m.label}</div>{m.note && <div className="text-xs text-slate-500">{m.note}</div>}</td>
            <td className="td"><Badge tone={m.basis === "estimate" ? "warn" : "muted"}>{m.basis === "estimate" ? "Estimate" : "Observed"}</Badge></td>
            <td className="td tabular-nums">{show(m, m.current)}</td><td className="td tabular-nums text-slate-600">{show(m, m.previous)}</td>
            <td className="td tabular-nums">{d == null ? "—" : <span className={good === undefined ? "" : good ? "text-emerald-800" : "text-red-800"}>{d > 0 ? "+" : ""}{d.toLocaleString("en-GB")}{UNIT[m.unit]}{good === undefined ? "" : good ? " (better)" : " (worse)"}</span>}</td></tr>); })}
      </Table>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Enquiries by original source">
          <Table head={["Source", "This period", "Previous"]} empty={!r.bySource.length}>{r.bySource.map((s) => <tr key={s.source}><td className="td">{sourceLabel(s.source)}</td><td className="td tabular-nums">{s.current}</td><td className="td tabular-nums text-slate-600">{s.previous}</td></tr>)}</Table>
        </Card>
        <Card title="How to read this">
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">{r.assumptions.map((a) => <li key={a}>{a}</li>)}
            <li>“Previous period” figures for status counts describe how those older enquiries stand today, so they are not a snapshot of how things looked then.</li></ul>
        </Card>
      </div>
    </>
  );
}
