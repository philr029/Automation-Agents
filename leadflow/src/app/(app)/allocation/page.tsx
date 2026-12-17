import Link from "next/link";
import { desc, inArray, isNull } from "drizzle-orm";
import { deleteAllocationRule, saveAllocationFallback, saveAllocationRule } from "@/app/ops-actions";
import { getDb, schema } from "@/db/client";
import { Badge, Card, Field, Notice, PageHeader, Stat, Table } from "@/components/ui";
import { ORIGINAL_SOURCES, type CrmLead, type CrmOwner } from "@/domain/types";
import { recommendOwner, type AllocationRule } from "@/engine/allocation";
import { can, requireUser } from "@/lib/session";
import { getSettings } from "@/lib/store";

export const metadata = { title: "Lead Allocation" };

function RuleForm({ r, owners, departments }: { r?: AllocationRule; owners: CrmOwner[]; departments: string[] }) {
  return (
    <form action={saveAllocationRule} className="grid gap-3 md:grid-cols-3">
      <Field label="Identifier"><input className="input" name="id" defaultValue={r?.id} readOnly={!!r} required pattern="[a-z0-9\-]{1,40}" /></Field>
      <Field label="Name"><input className="input" name="name" defaultValue={r?.name} required maxLength={80} /></Field>
      <Field label="How to choose"><select className="input" name="strategy" defaultValue={r?.strategy ?? "round_robin"}><option value="round_robin">Round robin</option><option value="least_open_leads">Fewest open leads</option></select></Field>
      <Field label="Only department"><select className="input" name="department" defaultValue={r?.department ?? ""}><option value="">Any</option>{departments.map((d) => <option key={d}>{d}</option>)}</select></Field>
      <Field label="Only source"><select className="input" name="originalSource" defaultValue={r?.originalSource ?? ""}><option value="">Any</option>{Object.entries(ORIGINAL_SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Only if the enquiry mentions" hint="Comma-separated words; any one is enough"><input className="input" name="keywords" defaultValue={r?.keywords.join(", ")} /></Field>
      <Field label="Owners to choose from" hint="Hold Ctrl or ⌘ to choose several"><select className="input h-28" name="ownerIds" multiple required defaultValue={r?.ownerIds ?? []}>{owners.map((o) => <option key={o.id} value={o.id} disabled={o.disabled}>{o.name}{o.type === "team" ? " (team)" : ""}{o.disabled ? " — disabled" : ""}</option>)}</select></Field>
      <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={r?.enabled ?? true} /> Enabled</label>
      <div className="self-end"><button className="btn btn-primary">{r ? "Save rule" : "Add rule"}</button></div>
    </form>
  );
}

export default async function Allocation({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), st = await getSettings(db), edit = can(user, "automation");
  const recs = await db.select({ entity: schema.crmRecords.entity, id: schema.crmRecords.id, data: schema.crmRecords.data }).from(schema.crmRecords).where(inArray(schema.crmRecords.entity, ["owner", "lead"]));
  const owners = new Map(recs.filter((r) => r.entity === "owner").map((r) => [r.id, r.data as unknown as CrmOwner]));
  const open = new Map<string, number>();
  for (const r of recs) { const l = r.data as unknown as CrmLead; if (r.entity === "lead" && l.state === "open" && l.ownerId) open.set(l.ownerId, (open.get(l.ownerId) ?? 0) + 1); }
  const ownerList = [...owners.values()].sort((a, b) => a.name.localeCompare(b.name));
  const sample = await db.select().from(schema.enquiries).where(isNull(schema.enquiries.resolvedAt)).orderBy(desc(schema.enquiries.submittedAt)).limit(40);
  const sim = sample.filter((e) => e.category === "new_sales_enquiry" || e.category === "existing_customer_enquiry").map((e) => ({ e, r: recommendOwner(e, st, owners, open) }));
  const departments = st.departments.map((d) => d.name), none = sim.filter((x) => !x.r.ownerId).length;
  return (
    <>
      <PageHeader title="Lead Allocation" description="Rules that recommend who should own a lead. Recommendation only: LeadFlow never changes ownership in Dynamics 365 — a person reassigns the lead there." />
      <Notice text={sp.notice} />
      <Notice tone="warn" text="Recommendation-only mode. These rules shape the suggestion shown on “assign owner” items in the Review Queue. Automatic assignment is not built and would need business sign-off first." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Rules" value={st.allocation.rules.length} hint={`${st.allocation.rules.filter((r) => r.enabled).length} enabled`} />
        <Stat label="Owners in Dynamics data" value={ownerList.filter((o) => !o.disabled).length} hint={`${ownerList.filter((o) => o.disabled).length} disabled, never suggested`} />
        <Stat label="Simulated enquiries" value={sim.length} hint="Most recent open sales enquiries" />
        <Stat label="No recommendation possible" value={none} tone={none ? "warn" : "ok"} hint="No rule matched and no fallback" />
      </div>

      <h2 className="mb-2 text-sm font-semibold">Rules (first match wins)</h2>
      <div className="space-y-3">
        {st.allocation.rules.map((r) => (
          <div key={r.id} className="card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div><span className="font-medium">{r.name}</span> <span className="text-slate-500">· {r.strategy === "round_robin" ? "round robin" : "fewest open leads"} across {r.ownerIds.map((o) => owners.get(o)?.name ?? o).join(", ")}</span></div>
              <div className="flex gap-1.5">{[r.department, r.originalSource && ORIGINAL_SOURCES[r.originalSource as keyof typeof ORIGINAL_SOURCES], r.keywords.length ? `mentions: ${r.keywords.join(", ")}` : ""].filter(Boolean).map((c) => <Badge key={c}>{c}</Badge>)}<Badge tone={r.enabled ? "ok" : "muted"}>{r.enabled ? "Enabled" : "Disabled"}</Badge></div>
            </div>
            {edit && <details className="mt-2"><summary className="link cursor-pointer text-sm">Edit</summary><div className="mt-3"><RuleForm r={r} owners={ownerList} departments={departments} />
              <form action={deleteAllocationRule} className="mt-2"><input type="hidden" name="id" value={r.id} /><button className="btn btn-sm btn-danger">Remove rule</button></form></div></details>}
          </div>
        ))}
        {!st.allocation.rules.length && <p className="card p-4 text-sm text-slate-600">No allocation rules yet. Until there are, the department owner lists set in Administration are used, choosing the listed owner with the fewest open leads.</p>}
      </div>
      {edit && <Card title="New rule" className="mt-4">{ownerList.length ? <RuleForm owners={ownerList} departments={departments} /> : <p className="text-sm text-slate-600">No owners have been read from Dynamics yet. Synchronise the Dynamics connection first.</p>}</Card>}
      <Card title="Fallback owner" className="mt-4">
        <form action={saveAllocationFallback} className="flex flex-wrap items-end gap-3">
          <Field label="Suggested when no rule matches"><select className="input" name="fallbackOwnerId" defaultValue={st.allocation.fallbackOwnerId} disabled={!edit}><option value="">Nobody — leave it for a person to choose</option>{ownerList.filter((o) => !o.disabled).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
          {edit && <button className="btn">Save</button>}
        </form>
      </Card>

      <h2 className="mt-6 mb-2 text-sm font-semibold">Simulation: what would be recommended now</h2>
      <p className="mb-2 text-sm text-slate-600">Calculated on this page from the current rules and the latest Dynamics data. Nothing is stored or sent anywhere.</p>
      <Table head={["Ref", "Customer", "Department", "Current owner", "Recommended", "Why"]} empty={!sim.length}>
        {sim.map(({ e, r }) => (
          <tr key={e.id}><td className="td whitespace-nowrap"><Link className="link" href={`/enquiries/${e.id}`}>ENQ-{e.ref}</Link></td><td className="td">{e.contactName ?? e.email ?? "—"}</td><td className="td">{e.department ?? "—"}</td>
            <td className="td">{e.assignedOwner ?? "—"}</td><td className="td">{r.ownerName ? <Badge tone={r.ownerName === e.assignedOwner ? "ok" : "info"}>{r.ownerName}</Badge> : <Badge tone="warn">None</Badge>}</td>
            <td className="td max-w-lg text-xs text-slate-600">{r.reasons.join(" ")}{r.skipped.length ? ` Not suggested: ${r.skipped.join("; ")}.` : ""}</td></tr>
        ))}
      </Table>
      <h2 className="mt-6 mb-2 text-sm font-semibold">Workload (open leads per owner, from the latest Dynamics data)</h2>
      <Table head={["Owner", "Type", "Open leads", "Status"]} empty={!ownerList.length}>
        {ownerList.map((o) => <tr key={o.id}><td className="td">{o.name}</td><td className="td">{o.type === "team" ? "Team" : "User"}</td><td className="td tabular-nums">{open.get(o.id) ?? 0}</td><td className="td">{o.disabled ? <Badge tone="bad">Disabled</Badge> : st.crm.unassignedOwnerIds.includes(o.id) ? <Badge tone="muted">Integration / default owner</Badge> : <Badge tone="ok">Available</Badge>}</td></tr>)}
      </Table>
    </>
  );
}
