import Link from "next/link";
import { ENQUIRY_STATUSES, ORIGINAL_SOURCES } from "@/domain/types";
import type { listEnquiries } from "@/lib/queries";
import { Badge, StatusBadge, Table, fmt, sourceLabel } from "./ui";

type Row = Awaited<ReturnType<typeof listEnquiries>>["rows"][number];
export const FLAG_LABELS: Record<string, string> = {
  no_email_notification: "No email notification", mail_failed: "Website mail failed", possible_duplicate: "Possible duplicate", low_extraction_confidence: "Low extraction confidence",
  invalid_email: "Invalid email", invalid_phone: "Invalid telephone",
};
export const flagLabel = (f: string) => f.startsWith("also:") ? `Also: ${ENQUIRY_STATUSES[f.slice(5) as keyof typeof ENQUIRY_STATUSES]?.label ?? f.slice(5)}` : FLAG_LABELS[f] ?? f;

export function EnquiryTable({ rows, showAction = false }: { rows: Row[]; showAction?: boolean }) {
  return (
    <Table head={["Ref", "Received (UK time)", "Customer", "Original source", "Events", "Status", showAction ? "Recommended action" : "Explanation", "Match"]} empty={!rows.length}>
      {rows.map((e) => (
        <tr key={e.id} className="hover:bg-slate-50">
          <td className="td whitespace-nowrap"><Link className="link" href={`/enquiries/${e.id}`}>ENQ-{e.ref}</Link></td>
          <td className="td whitespace-nowrap text-slate-600">{fmt(e.submittedAt)}</td>
          <td className="td"><div className="font-medium">{e.contactName ?? "—"}</div><div className="text-xs text-slate-500">{[e.company, e.email].filter(Boolean).join(" · ") || e.phone || "no contact details"}</div></td>
          <td className="td"><div>{sourceLabel(e.originalSource)}</div><div className="text-xs text-slate-500">{[e.website, e.formName].filter(Boolean).join(" · ")}</div></td>
          <td className="td tabular-nums">{e.eventCount}</td>
          <td className="td"><StatusBadge status={e.status} />{e.resolvedAt && <div className="mt-1"><Badge>Resolved</Badge></div>}
            <div className="mt-1 flex flex-wrap gap-1">{e.flags.map((f) => <Badge key={f} tone="warn">{flagLabel(f)}</Badge>)}</div></td>
          <td className="td max-w-md text-slate-700">{showAction ? e.recommendation?.summary ?? "—" : e.explanation}</td>
          <td className="td tabular-nums text-slate-600">{e.matchConfidence != null ? `${Math.round(e.matchConfidence * 100)}%` : "—"}</td>
        </tr>
      ))}
    </Table>
  );
}

export function FilterBar({ f, departments, statuses = true, extra, range }: { f: { days: number; source?: string; department?: string; status?: string[]; q?: string }; departments: string[]; statuses?: boolean; extra?: React.ReactNode; range?: { from?: string; to?: string } }) {
  return (
    <form className="card mb-4 flex flex-wrap items-end gap-3 p-3" method="get">
      <label><span className="label">Search</span><input className="input w-56" name="q" defaultValue={f.q} placeholder="Name, email, company, ENQ-123" /></label>
      <label><span className="label">Date range</span>
        <select className="input" name="days" defaultValue={String(f.days)}>{[1, 7, 14, 30, 90, 365].map((d) => <option key={d} value={d}>{d === 1 ? "Last 24 hours" : `Last ${d} days`}</option>)}</select></label>
      {range && <><label><span className="label">From (optional)</span><input className="input" type="date" name="from" defaultValue={range.from} /></label>
        <label><span className="label">To</span><input className="input" type="date" name="to" defaultValue={range.to} /></label></>}
      <label><span className="label">Original source</span>
        <select className="input" name="source" defaultValue={f.source ?? ""}><option value="">All sources</option>{Object.entries(ORIGINAL_SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label><span className="label">Department</span>
        <select className="input" name="department" defaultValue={f.department ?? ""}><option value="">All departments</option>{departments.map((d) => <option key={d}>{d}</option>)}</select></label>
      {statuses && <label><span className="label">Status</span>
        <select className="input" name="status" defaultValue={f.status?.[0] ?? ""}><option value="">All statuses</option>{Object.entries(ENQUIRY_STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>}
      {extra}
      <button className="btn btn-primary">Apply</button>
    </form>
  );
}
