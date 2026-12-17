import Link from "next/link";
import { decide, retryAction } from "@/app/actions";
import { reopenAction } from "@/app/ops-actions";
import type { schema } from "@/db/client";
import { ACTION_TYPES, CRM_WRITE_ACTIONS, type ActionType } from "@/domain/types";
import { Badge, fmt } from "./ui";

type Action = typeof schema.actions.$inferSelect;
const TONE: Record<string, string> = { pending: "warn", approved: "info", executed: "ok", rejected: "muted", dry_run: "muted", failed: "bad", superseded: "muted", executing: "bad", expired: "muted" };
const LABEL: Record<string, string> = { pending: "Awaiting approval", approved: "Approved — not yet executed", executed: "Executed", rejected: "Rejected", dry_run: "Dry run (logged only)", failed: "Failed", superseded: "No longer needed", executing: "Outcome unknown — verify", expired: "Expired — not decided in time" };

export function ActionPayload({ a }: { a: Action }) {
  const entries = Object.entries(a.payload).filter(([, v]) => v != null && v !== "" && !(Array.isArray(v) && !v.length));
  return (
    <dl className="mt-2 grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1 text-xs">
      {entries.map(([k, v]) => (<div key={k} className="contents"><dt className="text-slate-500">{k}</dt><dd className="break-words whitespace-pre-wrap text-slate-800">{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd></div>))}
    </dl>
  );
}

/** The values a proposal would write, next to what the enquiry says now. A difference means the proposal is out of date. */
export type Current = { contactName?: string | null; email?: string | null; phone?: string | null; company?: string | null };
function CompareValues({ a, current }: { a: Action; current: Current }) {
  const p = a.payload as Record<string, unknown>, name = [p.firstName, p.lastName].filter(Boolean).join(" ");
  const rows: [string, string | null | undefined, string][] = [["Name", current.contactName, name], ["Email", current.email, String(p.email ?? "")], ["Telephone", current.phone, String(p.phone ?? "")], ["Company", current.company, String(p.company ?? "")]];
  return (
    <div className="mt-2 overflow-x-auto"><table className="w-full border-collapse text-xs">
      <thead><tr><th className="th">Field</th><th className="th">Enquiry now</th><th className="th">Would be written to Dynamics</th><th className="th w-20" /></tr></thead>
      <tbody>{rows.map(([label, now, proposed]) => { const same = (now ?? "").trim().toLowerCase() === proposed.trim().toLowerCase() || (label === "Name" && !!now && now.trim().toLowerCase().endsWith(proposed.trim().toLowerCase()));
        return <tr key={label}><td className="td text-slate-600">{label}</td><td className="td break-words">{now || "—"}</td><td className="td break-words">{proposed || "—"}</td><td className="td">{same ? <Badge tone="ok">Same</Badge> : <Badge tone="warn">Differs</Badge>}</td></tr>; })}</tbody>
    </table></div>
  );
}

export function ActionCard({ a, canReview, returnTo, showEnquiry = false, current, bulkForm }: { a: Action; canReview: boolean; returnTo: string; showEnquiry?: boolean; current?: Current; /** id of a form that collects ticked cards for one bulk decision */ bulkForm?: string }) {
  const write = CRM_WRITE_ACTIONS.includes(a.type as ActionType);
  return (
    <div className="card p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="text-sm font-medium">{bulkForm && canReview && a.status === "pending" && <input type="checkbox" form={bulkForm} name="actionId" value={a.id} className="mr-2 align-middle" aria-label={`Select: ${a.summary}`} />}{a.summary}</div>
          <div className="mt-0.5 text-xs text-slate-500">{ACTION_TYPES[a.type as ActionType] ?? a.type} · proposed {fmt(a.createdAt)}{a.decidedBy ? ` · ${a.status === "rejected" ? "rejected" : "approved"} by ${a.decidedBy}` : ""}{a.attempts ? ` · ${a.attempts} attempt${a.attempts > 1 ? "s" : ""}` : ""}
            {showEnquiry && a.enquiryId && <> · <Link className="link" href={`/enquiries/${a.enquiryId}`}>open enquiry</Link></>}</div>
        </div>
        <div className="flex items-center gap-1.5">{write && <Badge tone="info">Writes to Dynamics</Badge>}<Badge tone={TONE[a.status]}>{LABEL[a.status] ?? a.status}</Badge></div>
      </div>
      {a.type === "create_lead" && current ? <CompareValues a={a} current={current} /> : null}
      <ActionPayload a={a} />
      {a.error && <p className="mt-2 rounded border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-900">{a.error}</p>}
      {a.result && a.status === "executed" && <p className="mt-2 text-xs text-emerald-800">{Object.entries(a.result).map(([k, v]) => `${k}: ${v}`).join(" · ")}</p>}
      {canReview && a.status === "pending" && (
        <form action={decide} className="mt-3 flex flex-wrap items-center gap-2">
          <input type="hidden" name="actionId" value={a.id} /><input type="hidden" name="returnTo" value={returnTo} />
          <input className="input max-w-xs" name="note" placeholder="Note (optional)" maxLength={500} aria-label="Decision note" />
          <button className="btn btn-primary" name="decision" value="approved">Approve</button>
          <button className="btn" name="decision" value="rejected">Reject</button>
        </form>
      )}
      {canReview && (a.status === "failed" || a.status === "approved") && (
        <form action={retryAction} className="mt-3"><input type="hidden" name="actionId" value={a.id} /><input type="hidden" name="returnTo" value={returnTo} /><button className="btn btn-sm">{a.status === "failed" ? "Retry" : "Execute now"}</button></form>
      )}
      {canReview && a.status === "expired" && (
        <form action={reopenAction} className="mt-3"><input type="hidden" name="actionId" value={a.id} /><button className="btn btn-sm">Reopen for review</button></form>
      )}
      {canReview && a.status === "executing" && (
        <form action={retryAction} className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-700">
          <input type="hidden" name="actionId" value={a.id} /><input type="hidden" name="returnTo" value={returnTo} />
          <label className="flex items-center gap-1.5"><input type="checkbox" name="confirm" value="verified" required /> I have checked Dynamics and the record was <b>not</b> created</label>
          <button className="btn btn-sm">Send again</button>
        </form>
      )}
    </div>
  );
}
