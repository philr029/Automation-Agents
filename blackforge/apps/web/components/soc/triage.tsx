"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Dialog, Field, Input, Notice, Select, Textarea, useToast } from "@/components/ui";
import { api, useGet, useRefresh } from "@/lib/api";
import { plural, words } from "@/lib/format";
import { SEVERITIES, TOUCHES, each, type Alert, type Incident, type List } from "./shared";

export type Move = "triaged" | "dismissed" | "new";
const COPY: Record<Move, { title: string; body: string; action: string; done: string }> = {
  triaged: { title: "Mark as triaged", body: "Someone has looked at this and it stays on record. Nothing else changes.", action: "Mark triaged", done: "marked triaged" },
  dismissed: { title: "Dismiss", body: "Use this when the activity is explained. Say why, so the next person doesn’t repeat the work.", action: "Dismiss", done: "dismissed" },
  new: { title: "Reopen", body: "This returns to the triage queue. The existing note is kept.", action: "Reopen", done: "reopened" },
};
const Failures = ({ list }: { list: { item: Alert; message: string }[] }) => <Notice tone="crit" title={`${plural(list.length, "alert")} could not be updated`}><ul>{list.map((f) => <li key={f.item.id}>{f.item.title}: {f.message}</li>)}</ul></Notice>;
const Subject = ({ alerts }: { alerts: Alert[] }) => <p className="text-label text-ink-2 [overflow-wrap:anywhere]">{alerts.length === 1 ? alerts[0].title : `${plural(alerts.length, "alert")}, including “${alerts[0].title}”`}</p>;

export function TriageDialog({ alerts: all, to, onClose, onDone }: { alerts: Alert[]; to: Move; onClose: () => void; onDone?: () => void }) {
  const refresh = useRefresh(), toast = useToast(), c = COPY[to];
  const [alerts, setAlerts] = useState(all), [note, setNote] = useState(all.length === 1 ? (all[0].triage_note ?? "") : ""), [busy, setBusy] = useState(false), [failed, setFailed] = useState<{ item: Alert; message: string }[]>([]);
  const missing = to === "dismissed" && !note.trim();
  async function go() {
    setBusy(true); setFailed([]);
    const r = await each(alerts, (a) => api(`/alerts/${a.id}`, { method: "PATCH", body: { status: to, ...(to === "new" ? { triaged_at: null } : alerts.length === 1 && all.length === 1 ? { triage_note: note.trim() || null } : note.trim() ? { triage_note: note.trim() } : {}) } }));
    if (r.done.length) { toast(`${plural(r.done.length, "alert")} ${c.done}`); await refresh(...TOUCHES); }
    setBusy(false); if (r.failed.length) { setFailed(r.failed); setAlerts(r.failed.map((f) => f.item)); } else { onDone?.(); onClose(); }
  }
  return (
    <Dialog open onClose={onClose} title={`${c.title}${alerts.length > 1 ? ` ${plural(alerts.length, "alert")}` : ""}`} description={c.body} footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" form="triage" busy={busy} disabled={missing}>{failed.length ? "Try again" : c.action}</Button></>}>
      <form id="triage" className="space-y-4" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <Subject alerts={alerts} />
        {to !== "new" && <Field label="Triage note" required={to === "dismissed"} help={all.length > 1 ? "Saved on every selected alert, replacing any note already there. Leave it empty to keep existing notes." : undefined}>{(p) => <Textarea {...p} value={note} onChange={(e) => setNote(e.target.value)} placeholder={to === "dismissed" ? "What explains this activity, and how you checked" : "What you checked and what is still open"} />}</Field>}
        {failed.length > 0 && <Failures list={failed} />}
      </form>
    </Dialog>
  );
}

export function EscalateDialog({ alerts: given, onClose, onDone }: { alerts: Alert[]; onClose: () => void; onDone?: () => void }) {
  const eligible = given.filter((a) => !a.incident_id), skipped = given.length - eligible.length;
  const refresh = useRefresh(), toast = useToast(), router = useRouter(), open = useGet<List<Incident>>("/incidents?status=new,investigating,contained&limit=200");
  const top = [...eligible].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity))[0];
  const [alerts, setAlerts] = useState(eligible), [mode, setMode] = useState<"new" | "existing">("new"), [iid, setIid] = useState(""), [title, setTitle] = useState(top?.title ?? ""), [severity, setSeverity] = useState(top?.severity ?? "medium"), [note, setNote] = useState(""), [busy, setBusy] = useState(false), [failed, setFailed] = useState<{ item: Alert; message: string }[]>([]);
  async function go() {
    setBusy(true); setFailed([]); let target = mode === "existing" ? iid : "";
    const r = await each(alerts, async (a) => { const x = await api<{ incident_id: string }>(`/alerts/${a.id}/escalate`, { method: "POST", body: { ...(target ? { incident_id: target } : { title: title.trim(), severity }), note: note.trim() || null } }); target = x.incident_id; });
    if (r.done.length) { toast(`${plural(r.done.length, "alert")} escalated to incident`); await refresh(...TOUCHES); }
    setBusy(false);
    if (r.failed.length) { setFailed(r.failed); setAlerts(r.failed.map((f) => f.item)); if (target) { setMode("existing"); setIid(target); } return; }
    onDone?.(); onClose(); router.push(`/soc/incidents/${target}`);
  }
  if (!eligible.length) return <Dialog open onClose={onClose} title="Escalate to incident" footer={<Button onClick={onClose}>Close</Button>}><p className="text-ink-2">{given.length === 1 ? "This alert already belongs to an incident." : "Every selected alert already belongs to an incident."}</p></Dialog>;
  return (
    <Dialog open onClose={onClose} title="Escalate to incident" description="An incident is a place to investigate. It does not mean a compromise has been confirmed." footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" form="escalate" busy={busy} disabled={mode === "existing" ? !iid : !title.trim()}>{failed.length ? "Try again" : "Escalate to incident"}</Button></>}>
      <form id="escalate" className="space-y-4" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <Subject alerts={alerts} />
        {skipped > 0 && <Notice>{plural(skipped, "selected alert")} already {skipped === 1 ? "belongs" : "belong"} to an incident and will be left as {skipped === 1 ? "it is" : "they are"}.</Notice>}
        <fieldset className="flex flex-wrap gap-x-6"><legend className="mb-1 text-label font-medium">Add to</legend>{(["new", "existing"] as const).map((m) => <label key={m} className="flex min-h-9 items-center gap-2 text-label pointer-coarse:min-h-11"><input type="radio" name="mode" className="size-4 accent-[var(--bf-cyan)]" checked={mode === m} onChange={() => setMode(m)} />{m === "new" ? "A new incident" : "An open incident"}</label>)}</fieldset>
        {mode === "new" ? <><Field label="Incident title" required>{(p) => <Input {...p} maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />}</Field><Field label="Severity" required help="Priority is set from this and can be changed on the incident.">{(p) => <Select {...p} options={SEVERITIES} value={severity} onChange={(e) => setSeverity(e.target.value)} />}</Field></>
          : <Field label="Incident" required help={open.error ? open.error.message : open.data && !open.data.items.length ? "There are no open incidents. Start a new one instead." : undefined}>{(p) => <Select {...p} value={iid} onChange={(e) => setIid(e.target.value)} blank={open.isPending ? "Loading incidents" : "Choose an incident"} options={(open.data?.items ?? []).map((i) => ({ value: i.id, label: `${i.reference} ${i.title} (${words(i.status)})` }))} />}</Field>}
        <Field label="Triage note">{(p) => <Textarea {...p} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why this needs an investigation" />}</Field>
        {failed.length > 0 && <Failures list={failed} />}
      </form>
    </Dialog>
  );
}
