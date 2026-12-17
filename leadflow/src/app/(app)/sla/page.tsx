import Link from "next/link";
import { and, inArray, isNull, sql } from "drizzle-orm";
import { deleteSlaPolicy, saveBankHolidays, saveSlaPolicy, saveWorkingHours } from "@/app/ops-actions";
import { getDb, schema } from "@/db/client";
import { Badge, Card, Field, Notice, PageHeader, Stat, StatusBadge, Table, fmtLocal } from "@/components/ui";
import { CATEGORIES, ORIGINAL_SOURCES } from "@/domain/types";
import { SLA_STATES, type SlaPolicy, type SlaState } from "@/engine/sla";
import { can, requireUser } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { scopeFor } from "@/lib/scope";
import { localDay } from "@/lib/time";

export const metadata = { title: "SLA Monitoring" };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function PolicyForm({ p, departments }: { p?: SlaPolicy; departments: string[] }) {
  const isDefault = p?.id === "default";
  return (
    <form action={saveSlaPolicy} className="grid gap-3 md:grid-cols-4">
      <Field label="Identifier" hint={p ? undefined : "Lowercase, e.g. commercial"}><input className="input" name="id" defaultValue={p?.id} readOnly={!!p} required pattern="[a-z0-9\-]{1,40}" /></Field>
      <Field label="Name"><input className="input" name="name" defaultValue={p?.name} required maxLength={80} /></Field>
      <Field label="Lead due within (minutes)"><input className="input" type="number" name="leadMinutes" min={1} defaultValue={p?.leadMinutes ?? 120} required /></Field>
      <Field label="Task due within (minutes)"><input className="input" type="number" name="taskMinutes" min={1} defaultValue={p?.taskMinutes ?? 240} required /></Field>
      {!isDefault && <>
        <Field label="Only department"><select className="input" name="department" defaultValue={p?.department ?? ""}><option value="">Any</option>{departments.map((d) => <option key={d}>{d}</option>)}</select></Field>
        <Field label="Only source"><select className="input" name="originalSource" defaultValue={p?.originalSource ?? ""}><option value="">Any</option>{Object.entries(ORIGINAL_SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Only category"><select className="input" name="category" defaultValue={p?.category ?? ""}><option value="">Any</option>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      </>}
      <Field label="Grace (minutes)"><input className="input" type="number" name="graceMinutes" min={0} defaultValue={p?.graceMinutes ?? 0} /></Field>
      <Field label="Escalate after breach (minutes)" hint="0 = no second alert"><input className="input" type="number" name="escalateAfterMinutes" min={0} defaultValue={p?.escalateAfterMinutes ?? 0} /></Field>
      <Field label="Warn at (% of allowance)"><input className="input" type="number" name="atRiskPercent" min={1} max={99} defaultValue={p?.atRiskPercent ?? 75} /></Field>
      <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="businessHours" defaultChecked={p?.businessHours ?? true} /> Count working hours only</label>
      <div className="self-end"><button className="btn btn-primary">{p ? "Save policy" : "Add policy"}</button></div>
    </form>
  );
}

export default async function Sla({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), st = await getSettings(db), edit = can(user, "automation");
  const tz = st.scheduling.timezone, cal = st.sla.calendar, e = schema.enquiries, scope = await scopeFor(db, user);
  const mine = scope ? (scope.length ? inArray(e.department, scope) : sql`false`) : undefined;
  const counts = Object.fromEntries((await db.select({ s: sql<string>`${e.sla}->>'state'`, n: sql<number>`count(*)::int` }).from(e).where(and(sql`${e.sla} is not null and ${e.resolution} is distinct from 'merged'`, mine)).groupBy(sql`${e.sla}->>'state'`)).map((r) => [r.s, r.n]));
  const hot = await db.select().from(e).where(and(isNull(e.resolvedAt), inArray(sql`${e.sla}->>'state'`, ["breached", "at_risk", "unknown"]), mine)).orderBy(sql`${e.sla}->>'dueAt'`).limit(200);
  const departments = st.departments.map((d) => d.name);
  const today = localDay(new Date(), tz), upcoming = cal.holidays.filter((h) => h >= today);
  const n = (k: SlaState) => counts[k] ?? 0, decided = n("met") + n("met_late") + n("breached");
  return (
    <>
      <PageHeader title="SLA Monitoring" description="How quickly each enquiry is recorded in Dynamics and given a follow-up task, measured against the policy that applies to it. Clocks are evaluated every 15 minutes and after every synchronisation." />
      <Notice text={sp.notice} />
      {!st.sla.enabled && <Notice tone="warn" text="SLA monitoring is switched off. No clocks are running and no SLA alerts are raised." />}
      {st.sla.enabled && !upcoming.length && <Notice tone="warn" text="No bank holidays or closures are on the calendar from today onwards. Until they are added below, public holidays are counted as working days and deadlines on those days will be too early." />}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Compliance" basis="observed" value={decided ? `${Math.round((n("met") / decided) * 100)}%` : "—"} hint={decided ? `${n("met")} met of ${decided} finished or breached (all time)` : "Nothing finished yet"} />
        {(["breached", "at_risk", "on_track", "met_late", "unknown"] as SlaState[]).map((k) => <Stat key={k} label={SLA_STATES[k].label} basis="observed" value={n(k)} tone={n(k) && (k === "breached" ? "bad" : k === "at_risk" || k === "unknown" ? "warn" : undefined) || undefined} href={`/enquiries?all=1&sla=${k}`} />)}
      </div>

      <h2 className="mb-2 text-sm font-semibold">Needs attention ({hot.length})</h2>
      <Table head={["Ref", "Received (UK)", "Customer", "Department", "Status", "SLA", "Outstanding step", "Due (UK)", "Policy"]} empty={!hot.length}>
        {hot.map((x) => { const s = x.sla!, m = s.milestones.find((y) => y.state === s.state) ?? s.milestones[0]; return (
          <tr key={x.id}>
            <td className="td whitespace-nowrap"><Link className="link" href={`/enquiries/${x.id}`}>ENQ-{x.ref}</Link></td>
            <td className="td whitespace-nowrap text-slate-600">{fmtLocal(x.submittedAt, tz)}</td>
            <td className="td">{x.contactName ?? x.email ?? "—"}</td><td className="td">{x.department ?? "—"}</td>
            <td className="td"><StatusBadge status={x.status} /></td>
            <td className="td"><Badge tone={SLA_STATES[s.state].tone}>{SLA_STATES[s.state].label}</Badge></td>
            <td className="td max-w-sm text-slate-700">{m ? `${m.label}: ${m.note}` : s.note}</td>
            <td className="td whitespace-nowrap">{fmtLocal(s.dueAt, tz)}</td><td className="td">{s.policyName}</td>
          </tr>); })}
      </Table>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <Card title="Working hours">
          <form action={saveWorkingHours} className="space-y-3">
            <fieldset disabled={!edit} className="space-y-3">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={st.sla.enabled} /> SLA monitoring switched on</label>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">{DAYS.map((d, i) => <label key={d} className="flex items-center gap-1.5"><input type="checkbox" name="workDays" value={i} defaultChecked={cal.workDays.includes(i)} /> {d}</label>)}</div>
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Day starts"><input className="input" type="time" name="start" defaultValue={cal.start} required /></Field>
                <Field label="Day ends"><input className="input" type="time" name="end" defaultValue={cal.end} required /></Field>
                {edit && <button className="btn btn-primary">Save hours</button>}
              </div>
            </fieldset>
            <p className="text-xs text-slate-500">Times are UK time ({tz}); British Summer Time is applied automatically.</p>
          </form>
        </Card>
        <Card title={`Bank holidays and closures (${cal.holidays.length})`}>
          <p className="text-sm text-slate-700">{upcoming.length ? `Next: ${upcoming.slice(0, 8).join(", ")}${upcoming.length > 8 ? ` and ${upcoming.length - 8} more` : ""}.` : "None from today onwards."}</p>
          {edit && <form action={saveBankHolidays} className="mt-3 space-y-2">
            <Field label="Dates" hint="One per line (2027-01-01 or 01/01/2027), or paste the contents of gov.uk/bank-holidays.json. LeadFlow does not download or assume holiday dates.">
              <textarea className="input font-mono text-xs" name="text" rows={4} required /></Field>
            <div className="flex flex-wrap items-end gap-3">
              <Field label="If JSON: division"><select className="input" name="division" defaultValue="england-and-wales"><option value="england-and-wales">England and Wales</option><option value="scotland">Scotland</option><option value="northern-ireland">Northern Ireland</option></select></Field>
              <Field label="How"><select className="input" name="mode" defaultValue="add"><option value="add">Add to the calendar</option><option value="replace">Replace the calendar</option></select></Field>
              <button className="btn btn-primary">Save dates</button>
            </div>
          </form>}
        </Card>
      </div>

      <h2 className="mt-6 mb-2 text-sm font-semibold">Policies</h2>
      <p className="mb-2 text-sm text-slate-600">The policy with the most matching conditions applies; the default covers everything else. The default targets are placeholders until the business agrees its own.</p>
      <div className="space-y-3">
        {st.sla.policies.map((p) => (
          <div key={p.id} className="card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm"><span className="font-medium">{p.name}</span> <span className="text-slate-500">· lead within {p.leadMinutes} min · task within {p.taskMinutes} min · {p.businessHours ? "working hours" : "elapsed time"}{p.graceMinutes ? ` · ${p.graceMinutes} min grace` : ""} · warn at {p.atRiskPercent}%{p.escalateAfterMinutes ? ` · escalates ${p.escalateAfterMinutes} min after a breach` : ""}</span></div>
              <div className="flex gap-1.5">{[p.department, p.originalSource && ORIGINAL_SOURCES[p.originalSource as keyof typeof ORIGINAL_SOURCES], p.category && CATEGORIES[p.category as keyof typeof CATEGORIES]].filter(Boolean).map((c) => <Badge key={c}>{c}</Badge>)}{p.id === "default" && <Badge tone="info">Default</Badge>}</div>
            </div>
            {edit && <details className="mt-2"><summary className="link cursor-pointer text-sm">Edit</summary><div className="mt-3"><PolicyForm p={p} departments={departments} />
              {p.id !== "default" && <form action={deleteSlaPolicy} className="mt-2"><input type="hidden" name="id" value={p.id} /><button className="btn btn-sm btn-danger">Remove policy</button></form>}</div></details>}
          </div>
        ))}
      </div>
      {edit && <Card title="New policy" className="mt-4"><PolicyForm departments={departments} /></Card>}
    </>
  );
}
