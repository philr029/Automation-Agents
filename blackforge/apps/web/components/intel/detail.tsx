"use client";
import { Bookmark, ListTodo, ShieldPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useGet, useSend } from "@/lib/api";
import { day, overdue, time } from "@/lib/format";
import { useCan } from "@/lib/me";
import { RecordDialog, type F } from "../record-form";
import { Button, Facts, Field, Load, Notice, Page, Problem, Region, Skeleton, Status, Tag, Textarea, useToast } from "../ui";
import { ExternalAddress, ReviewSelect, SeverityMark, saveRefresh, sourceName, useSaveAdvisory } from "./shared";

const sev = ["critical", "high", "medium", "low", { value: "info", label: "Informational" }];
export function AdvisoryDetail({ id }: { id: string }) {
  const q = useGet<any>(`/intel/advisories/${encodeURIComponent(id)}`), can = useCan(), save = useSaveAdvisory(), toast = useToast(), [open, setOpen] = useState<"finding" | "task" | null>(null), [made, setMade] = useState<{ what: string; href: string } | null>(null);
  const back = { href: "/intel", label: "Threat intelligence" };
  if (!q.data) return <Page title="Advisory" back={back}>{q.error ? <Problem error={q.error} retry={() => void q.refetch()} /> : <Skeleton rows={8} />}</Page>;
  const a = q.data, credit = `Source: ${a.source_name}, ${a.external_id}${a.url ? `\n${a.url}` : ""}`, title = (a.title.includes(a.external_id) ? a.title : `${a.external_id}: ${a.title}`).slice(0, 300);
  const finding: F[] = [
    { name: "title", label: "Title", required: true, default: title }, { name: "severity", label: "Severity", type: "select", options: sev, default: a.severity ?? "medium", half: true, help: "Set this for your environment. The published score does not know it." }, { name: "due_on", label: "Fix by", type: "date", default: a.due_on ?? undefined, half: true },
    { name: "description", label: "Description", type: "textarea", rows: 7, default: [a.summary, credit].filter(Boolean).join("\n\n") }, { name: "recommendation", label: "Recommendation", type: "textarea", rows: 3, default: a.remediation ?? undefined },
  ];
  const task: F[] = [{ name: "title", label: "Title", required: true, default: `Review ${title}`.slice(0, 300) }, { name: "priority", label: "Priority", type: "select", options: ["low", "medium", "high"], default: a.known_exploited || ["critical", "high"].includes(a.severity) ? "high" : "medium", half: true }, { name: "due_on", label: "Due", type: "date", default: a.due_on ?? undefined, half: true }, { name: "description", label: "Description", type: "textarea", default: credit }];
  const links = [...new Set([a.url, ...a.reference_urls].filter(Boolean))] as string[];
  return (
    <Page title={a.title} back={back} sub={<span className="flex flex-wrap items-center gap-x-5 gap-y-1"><span className="data">{a.external_id}</span><SeverityMark value={a.severity} />{a.known_exploited && <Status tone="crit">Known exploited</Status>}<span className="text-label">{a.source_name}</span></span>}
      actions={can && <><Button icon={ListTodo} onClick={() => setOpen("task")}>Create task</Button><Button icon={ShieldPlus} onClick={() => setOpen("finding")}>Create finding</Button>{!a.saved_id && <Button kind="primary" icon={Bookmark} busy={save.isPending} onClick={() => save.mutate({ advisory_id: id }, { onError: (e) => toast(e.message, "crit") })}>Save for review</Button>}</>}>
      {made && <Notice tone="good" title={`${made.what} created`} action={<Link href={made.href} className="text-label font-medium text-cyan underline">Open {made.what.toLowerCase()}</Link>} />}
      {a.matches.length > 0 && <Notice tone="warn" title="This names software in your inventory">{a.matches.join(", ")}. Matching uses names only, so check the affected versions before treating this as a weakness you have.</Notice>}
      <div className="mt-4 grid gap-x-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <Region title="Summary"><p className="max-w-[72ch] whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{a.summary || "The source published no summary."}</p></Region>
          <Region title="Remediation" note="As published by the source">{a.remediation ? <p className="max-w-[72ch] whitespace-pre-line text-ink-2 [overflow-wrap:anywhere]">{a.remediation}</p> : <p className="text-ink-3">None published. Check the vendor’s own guidance.</p>}</Region>
          <Region title="Affected products" note={a.products.length ? `${a.products.length} named by the source` : undefined}>{a.products.length ? <Products list={a.products} /> : <p className="text-ink-3">The source names no products{a.vendor ? ` beyond the vendor, ${a.vendor}` : ""}.</p>}</Region>
          <Region title="References" note="Addresses come from the advisory. BLACKFORGE has not checked them, and nothing is contacted until you choose Open.">{links.length ? links.map((u) => <ExternalAddress key={u} url={u} />) : <p className="text-ink-3">No references published.</p>}</Region>
        </div>
        <aside className="min-w-0">
          {a.saved_id && <Region title="Your review"><Review key={a.saved_id} a={a} can={can} /></Region>}
          <Region title="Details"><Facts className="" rows={[["Vendor", a.vendor], ["Published", day(a.published_at)], ["Last changed", day(a.modified_at)], ["CISA due date", a.due_on ? <span key="d" className={overdue(a.due_on) ? "text-warn" : ""}>{day(a.due_on)}{overdue(a.due_on) ? " (passed)" : ""}</span> : "None"], ["Known exploited", a.known_exploited ? "Yes" : "Not reported by this source"], ["CVSS score", a.cvss_score != null ? Number(a.cvss_score).toFixed(1) : "Not scored"], ["CVSS vector", a.cvss_vector ? <span key="v" className="data">{a.cvss_vector}</span> : "–"], ["Fix available", a.patch_available == null ? "Not stated" : a.patch_available ? "Yes" : "No"]]} /></Region>
          {a.related.length > 0 && <Region title="Same identifier, other sources"><ul>{a.related.map((r: any) => <li key={r.id} className="border-b border-line py-2"><Link href={`/intel/${r.id}`} className="text-label text-cyan underline">{sourceName(r.source)}</Link><p className="text-cap text-ink-3">{r.title}</p></li>)}</ul></Region>}
          <Region title="Source"><Facts className="" rows={[["Published by", a.source_name], ["Stored here", time(a.fetched_at)], ["Source last updated", a.last_success_at ? time(a.last_success_at) : "Never"]]} /><p className="mt-3 text-cap text-ink-3">{a.attribution}</p></Region>
        </aside>
      </div>
      <RecordDialog open={open === "finding"} onClose={() => setOpen(null)} wide title="New finding" description="Record this only if you have confirmed it affects something you are responsible for." path="/findings" fields={finding} submit="Create finding" refresh={["/findings", "/dashboard"]} onSaved={(r) => setMade({ what: "Finding", href: `/findings/${r.id}` })} />
      <RecordDialog open={open === "task"} onClose={() => setOpen(null)} title="New task" path="/tasks" fields={task} submit="Create task" refresh={["/tasks", "/dashboard"]} onSaved={() => setMade({ what: "Task", href: "/engagements?tab=board" })} />
    </Page>
  );
}
function Products({ list }: { list: string[] }) { const [all, set] = useState(false), shown = all ? list : list.slice(0, 24); return <div className="flex flex-wrap gap-1.5">{shown.map((p) => <Tag key={p}><span className="[overflow-wrap:anywhere]">{p}</span></Tag>)}{list.length > 24 && <Button small kind="quiet" onClick={() => set(!all)}>{all ? "Show fewer" : `Show all ${list.length}`}</Button>}</div>; }
function Review({ a, can }: { a: any; can: boolean }) {
  const [notes, setNotes] = useState(a.saved_notes ?? ""), toast = useToast(), m = useSend<any, { notes: string | null }>("PATCH", `/saved-advisories/${a.saved_id}`, { refresh: saveRefresh, onSuccess: () => toast("Review notes saved") });
  useEffect(() => setNotes(a.saved_notes ?? ""), [a.saved_notes]);
  if (!can) return <><Status value={a.saved_status} /><p className="mt-3 whitespace-pre-line text-ink-2">{a.saved_notes}</p></>;
  return <div className="space-y-4"><ReviewSelect id={a.saved_id} value={a.saved_status} title={a.external_id} /><Field label="Notes">{(p) => <Textarea {...p} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field><Button small busy={m.isPending} disabled={notes === (a.saved_notes ?? "")} onClick={() => m.mutate({ notes: notes || null }, { onError: (e) => toast(e.message, "crit") })}>Save notes</Button></div>;
}
