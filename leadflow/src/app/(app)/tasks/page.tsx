import { getDb } from "@/db/client";
import { EnquiryTable } from "@/components/enquiries";
import { deleteTaskTemplate, saveTaskTemplate } from "@/app/platform-actions";
import { Badge, Card, Field, Notice, PageHeader, Stat, Table, fmt } from "@/components/ui";
import { CATEGORIES } from "@/domain/types";
import type { Settings } from "@/domain/settings";
import { can } from "@/lib/session";
import { getSettings } from "@/lib/store";
import { crmAvailability } from "@/engine/reconcile";
import { TASK_ISSUES, monitorTasks } from "@/engine/taskMonitor";
import { scopeFor } from "@/lib/scope";
import { requireUser } from "@/lib/session";
import { listEnquiries, parseFilters } from "@/lib/queries";

export const metadata = { title: "Dynamics Tasks" };

type Template = Settings["tasks"]["templates"][number];
function TemplateForm({ t, departments }: { t?: Template; departments: string[] }) {
  return (
    <form action={saveTaskTemplate} className="grid gap-3 md:grid-cols-3">
      <Field label="Identifier" hint={t ? undefined : "Lowercase, e.g. commercial-callback"}><input className="input" name="id" defaultValue={t?.id} readOnly={!!t} required pattern="[a-z0-9\-]{1,40}" /></Field>
      <Field label="Name"><input className="input" name="name" defaultValue={t?.name} required maxLength={80} /></Field>
      <Field label="Due after (working minutes)"><input className="input" type="number" name="dueWorkingMinutes" min={1} defaultValue={t?.dueWorkingMinutes ?? 240} required /></Field>
      <div className="md:col-span-2"><Field label="Task subject" hint="{{contactName}}, {{company}}, {{ref}} and {{description}} are replaced with the enquiry’s details"><input className="input" name="subject" defaultValue={t?.subject ?? "Follow up: {{contactName}}"} required maxLength={200} /></Field></div>
      <Field label="Priority"><select className="input" name="priority" defaultValue={String(t?.priority ?? 1)}><option value="0">Low</option><option value="1">Normal</option><option value="2">High</option></select></Field>
      <div className="md:col-span-3"><Field label="Task description"><textarea className="input" name="description" rows={2} maxLength={2000} defaultValue={t?.description ?? "{{description}}"} /></Field></div>
      <Field label="Only department"><select className="input" name="department" defaultValue={t?.department ?? ""}><option value="">Any</option>{departments.map((d) => <option key={d}>{d}</option>)}</select></Field>
      <Field label="Only category"><select className="input" name="category" defaultValue={t?.category ?? ""}><option value="">Any</option>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={t?.enabled ?? true} /> Enabled</label>
      <div><button className="btn btn-primary">{t ? "Save template" : "Add template"}</button></div>
    </form>
  );
}

export default async function Tasks({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), scope = await scopeFor(db, user), f = { ...parseFilters(sp, { days: 90 }), scope };
  const kind = sp.kind in TASK_ISSUES ? sp.kind : undefined;
  const crm = await crmAvailability(db, new Date());
  const st = await getSettings(db), edit = can(user, "automation"), departments = st.departments.map((d) => d.name);
  // Task findings span every lead in Dynamics, so they are shown only to people who are not limited to a department.
  const issues = crm.available && scope === null ? await monitorTasks(db) : [];
  const followUp = await listEnquiries(db, { ...f, status: ["missing_dynamics_task", "overdue_follow_up"], unresolved: true, page: 1 }, 100);
  const counts = Object.fromEntries(Object.keys(TASK_ISSUES).map((k) => [k, issues.filter((i) => i.kind === k).length]));
  const shown = kind ? issues.filter((i) => i.kind === kind) : issues;
  return (
    <>
      <PageHeader title="Dynamics Tasks" description="Follow-up monitoring across Dynamics 365 tasks. Findings are recommendations: tasks are only created through an approved action in the Review Queue." />
      <Notice text={sp.notice} />
      {!crm.available && <Notice tone="bad" text={`Task findings are unavailable: ${crm.reason}.`} />}
      {scope !== null && <Notice text="Dynamics-wide task findings are not shown because your access is limited to a department. The follow-up list below covers your department's enquiries." />}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        {Object.entries(TASK_ISSUES).map(([k, label]) => <Stat key={k} label={label} value={counts[k]} tone={counts[k] ? "warn" : undefined} href={`/tasks?kind=${k}`} />)}
      </div>
      <h2 className="mb-2 text-sm font-semibold">Enquiries requiring follow-up ({followUp.total})</h2>
      <EnquiryTable rows={followUp.rows} showAction />
      <h2 className="mt-6 mb-2 text-sm font-semibold">Task findings {kind && <>· {TASK_ISSUES[kind as keyof typeof TASK_ISSUES]} <a className="link ml-2 font-normal" href="/tasks">show all</a></>}</h2>
      <Table head={["Finding", "Task / lead", "Detail", "Owner", "Due (UK time)"]} empty={!shown.length}>
        {shown.map((i, n) => (
          <tr key={n}><td className="td"><Badge tone="warn">{TASK_ISSUES[i.kind]}</Badge></td><td className="td">{i.subject ?? "—"}<div className="font-mono text-xs text-slate-400">{i.taskId ?? i.leadId}</div></td>
            <td className="td">{i.detail}</td><td className="td">{i.owner ?? "—"}</td><td className="td whitespace-nowrap">{fmt(i.due)}</td></tr>
        ))}
      </Table>
      <h2 className="mt-6 mb-2 text-sm font-semibold">Task templates ({st.tasks.templates.length})</h2>
      <p className="mb-2 text-sm text-slate-600">Wording, priority and due time for proposed follow-up tasks. The due time counts working hours from the business calendar. The most specific enabled template that fits the enquiry is used when a rule has no subject of its own, or when the rule names one with <span className="font-mono text-xs">{'{"templateId":"…"}'}</span> in its parameters. Tasks are still only proposed: a reviewer approves each one.</p>
      <div className="space-y-3">
        {st.tasks.templates.map((t) => (
          <div key={t.id} className="card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="min-w-0"><span className="font-medium">{t.name}</span> <span className="font-mono text-xs text-slate-500">{t.id}</span><div className="text-xs text-slate-500">“{t.subject}” · due after {t.dueWorkingMinutes} working minutes · {["low", "normal", "high"][t.priority]} priority</div></div>
              <div className="flex flex-wrap gap-1.5">{[t.department, t.category && CATEGORIES[t.category as keyof typeof CATEGORIES]].filter(Boolean).map((c) => <Badge key={c}>{c}</Badge>)}<Badge tone={t.enabled ? "ok" : "muted"}>{t.enabled ? "Enabled" : "Disabled"}</Badge></div>
            </div>
            {edit && <details className="mt-2"><summary className="link cursor-pointer text-sm">Edit</summary><div className="mt-3"><TemplateForm t={t} departments={departments} />
              <form action={deleteTaskTemplate} className="mt-2"><input type="hidden" name="id" value={t.id} /><button className="btn btn-sm btn-danger">Remove template</button></form></div></details>}
          </div>))}
        {!st.tasks.templates.length && <p className="card p-4 text-sm text-slate-600">No templates yet. Until there are, each rule’s own subject and due time are used.</p>}
      </div>
      {edit && <Card title="New task template" className="mt-4"><TemplateForm departments={departments} /></Card>}
      <Card title="Task rules" className="mt-4"><p className="text-sm text-slate-600">Subject, description, owner, due date, priority, category and department for recommended tasks are set per rule under <a className="link" href="/automation">Automation Rules</a>. Allowed categories and owner checks are in <a className="link" href="/admin">Administration</a>.</p></Card>
    </>
  );
}
