import { getDb } from "@/db/client";
import { EnquiryTable } from "@/components/enquiries";
import { Badge, Card, Notice, PageHeader, Stat, Table, fmt } from "@/components/ui";
import { crmAvailability } from "@/engine/reconcile";
import { TASK_ISSUES, monitorTasks } from "@/engine/taskMonitor";
import { listEnquiries, parseFilters } from "@/lib/queries";

export const metadata = { title: "Dynamics Tasks" };

export default async function Tasks({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams, db = await getDb(), f = parseFilters(sp, { days: 90 });
  const kind = sp.kind in TASK_ISSUES ? sp.kind : undefined;
  const crm = await crmAvailability(db, new Date());
  const issues = crm.available ? await monitorTasks(db) : [];
  const followUp = await listEnquiries(db, { ...f, status: ["missing_dynamics_task", "overdue_follow_up"], unresolved: true, page: 1 }, 100);
  const counts = Object.fromEntries(Object.keys(TASK_ISSUES).map((k) => [k, issues.filter((i) => i.kind === k).length]));
  const shown = kind ? issues.filter((i) => i.kind === kind) : issues;
  return (
    <>
      <PageHeader title="Dynamics Tasks" description="Follow-up monitoring across Dynamics 365 tasks. Findings are recommendations: tasks are only created through an approved action in the Review Queue." />
      {!crm.available && <Notice tone="bad" text={`Task findings are unavailable: ${crm.reason}.`} />}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        {Object.entries(TASK_ISSUES).map(([k, label]) => <Stat key={k} label={label} value={counts[k]} tone={counts[k] ? "warn" : undefined} href={`/tasks?kind=${k}`} />)}
      </div>
      <h2 className="mb-2 text-sm font-semibold">Enquiries requiring follow-up ({followUp.total})</h2>
      <EnquiryTable rows={followUp.rows} showAction />
      <h2 className="mt-6 mb-2 text-sm font-semibold">Task findings {kind && <>· {TASK_ISSUES[kind as keyof typeof TASK_ISSUES]} <a className="link ml-2 font-normal" href="/tasks">show all</a></>}</h2>
      <Table head={["Finding", "Task / lead", "Detail", "Owner", "Due (UTC)"]} empty={!shown.length}>
        {shown.map((i, n) => (
          <tr key={n}><td className="td"><Badge tone="warn">{TASK_ISSUES[i.kind]}</Badge></td><td className="td">{i.subject ?? "—"}<div className="font-mono text-xs text-slate-400">{i.taskId ?? i.leadId}</div></td>
            <td className="td">{i.detail}</td><td className="td">{i.owner ?? "—"}</td><td className="td whitespace-nowrap">{fmt(i.due)}</td></tr>
        ))}
      </Table>
      <Card title="Task rules" className="mt-4"><p className="text-sm text-slate-600">Subject, description, owner, due date, priority, category and department for recommended tasks are set per rule under <a className="link" href="/automation">Automation Rules</a>. Allowed categories and owner checks are in <a className="link" href="/admin">Administration</a>.</p></Card>
    </>
  );
}
