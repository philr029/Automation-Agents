import { getDb } from "@/db/client";
import { Badge, Card, PageHeader, Stat, Table } from "@/components/ui";
import { requireUser } from "@/lib/session";
import { catalogFindings, timeSavedEstimate } from "@/modules/connect/quality";

export const metadata = { title: "Data Quality" };
export const dynamic = "force-dynamic";
const TONE = { high: "bad", medium: "warn", low: "muted" } as const;

export default async function Quality() {
  await requireUser("automation");
  const db = await getDb(), findings = await catalogFindings(db), est = await timeSavedEstimate(db);
  const n = (s: string) => findings.filter((f) => f.severity === s).length;
  return (
    <>
      <PageHeader title="Data Quality" description="Checks on the course, price and course-date records Connect has read from Dynamics. These are fixed rules, not AI. Connect reports problems and says where to fix them; it does not change Dynamics records." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="High" value={n("high")} tone={n("high") ? "bad" : "ok"} basis="observed" />
        <Stat label="Medium" value={n("medium")} tone={n("medium") ? "warn" : undefined} basis="observed" />
        <Stat label="Low" value={n("low")} basis="observed" />
        <Stat label={`Administrative time saved, last ${est.days} days`} value={est.totalMinutes ? `${(est.totalMinutes / 60).toFixed(1)} h` : "—"} hint="Estimate. Method below." basis="estimate" />
      </div>
      <Card title="Findings" className="mb-4">
        <Table head={["Severity", "Area", "Record", "Problem", "Where to fix it"]} empty={!findings.length}>
          {findings.map((f, i) => <tr key={i}><td className="td"><Badge tone={TONE[f.severity]}>{f.severity}</Badge></td><td className="td text-sm">{f.area}</td><td className="td text-sm text-ink">{f.record}</td><td className="td text-sm text-ink-2">{f.issue}</td><td className="td text-sm text-ink-2">{f.fix}</td></tr>)}
        </Table>
        {!findings.length && <p className="p-4 text-center text-sm text-ink-2">No problems found in the synchronised records. If nothing has been synchronised yet, there is nothing to check.</p>}
      </Card>
      <Card title="How the time estimate is worked out">
        <p className="mb-2 text-sm text-ink-2">This is an <b>estimate</b>, not a measurement: an observed count multiplied by an assumed number of minutes for doing the same thing by hand. The assumptions are set in <code>src/modules/connect/quality.ts</code> and have not been timed in your organisation. It is not a financial figure.</p>
        <Table head={["What was counted", "Count (observed)", "Assumed minutes each", "Assumption", "Minutes"]}>
          {est.lines.map((l) => <tr key={l.label}><td className="td text-sm">{l.label}</td><td className="td text-sm tabular-nums">{l.count}</td><td className="td text-sm tabular-nums">{l.minutes}</td><td className="td text-xs text-ink-2">{l.basis}</td><td className="td text-sm tabular-nums">{l.count * l.minutes}</td></tr>)}
        </Table>
      </Card>
    </>
  );
}
