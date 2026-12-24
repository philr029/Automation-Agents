import { notFound } from "next/navigation";
import { ActionForm } from "@/components/client";
import { ReportView } from "@/components/report-view";
import { DemoTag, Head, Note, Status } from "@/components/ui";
import { dbFor, requireOrg } from "@/lib/auth";
import { fmtDate } from "@/lib/format";
import { isId } from "@/lib/records";
import type { ReportDoc } from "@/lib/reports/data";
import { managers, staff } from "@/lib/roles";
import { approveReport, archiveReport } from "../actions";
export const metadata = { title: "Report" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, s = await requireOrg(staff); if (!isId(id)) notFound(); const [r] = await dbFor(s, (q) => q("select r.*, u.name as approver from reports r left join users u on u.id = r.approved_by where r.id = $1", [id])); if (!r) notFound(); const doc = r.snapshot as ReportDoc, man = managers.includes(s.org.role);
  return <><Head crumbs={[{ href: "/app/reports", label: "Reports" }, { label: r.ref }]} title={r.title} intro={<span className="flex flex-wrap items-center gap-2"><Status tone={r.status === "approved" ? "good" : "neutral"}>{r.status === "approved" ? "Approved" : "Draft"}</Status><span>{doc.client}, {fmtDate(doc.date)}, version {r.version}</span>{doc.demo && <DemoTag />}</span>} actions={<>{[["pdf", "PDF"], ["docx", "Word"], ["xlsx", "Excel"], ["csv", "CSV"]].map(([f, l], i) => <a key={f} className={`btn ${i ? "btn-secondary" : "btn-primary"}`} href={`/api/reports/${id}?format=${f}`}>{l}</a>)}</>} />
    <div className="mb-7">{r.status === "approved" ? <Note tone="good">Approved by {r.approver} on {fmtDate(r.approved_at)}. It can no longer change.</Note> : <Note title="Draft until someone approves it"><p>Every page of a draft says that it has not been approved.</p>{man && <div className="mt-3"><ActionForm inline action={approveReport.bind(null, id)} submit="Approve report" confirm="Approve this report? It is locked and cannot change." /></div>}</Note>}</div><ReportView r={doc} />{man && <div className="mt-10"><ActionForm inline kind="quiet" action={archiveReport.bind(null, id)} submit="Archive report" /></div>}</>;
}
