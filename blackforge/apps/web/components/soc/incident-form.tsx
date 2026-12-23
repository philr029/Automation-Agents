"use client";
import { useState } from "react";
import { RecordDialog, type F } from "@/components/record-form";
import { useToast } from "@/components/ui";
import { api, useRefresh } from "@/lib/api";
import { words } from "@/lib/format";
import { CATEGORIES, PRIORITIES, SEVERITIES, TOUCHES, useMembers, type Incident } from "./shared";

export function IncidentDialog({ open, onClose, record, onSaved }: { open: boolean; onClose: () => void; record?: Incident | null; onSaved?: (i: Incident) => void }) {
  const who = useMembers();
  const fields: F[] = [
    { name: "title", label: "Title", required: true, placeholder: "What was seen, in one line" },
    { name: "description", label: "Description", type: "textarea", rows: 5, help: "Say what is known and what is still an assumption." },
    { name: "category", label: "Category", type: "select", options: CATEGORIES, half: true, default: "other" }, { name: "severity", label: "Severity", type: "select", options: SEVERITIES, half: true, default: "medium" },
    { name: "priority", label: "Priority", type: "select", options: PRIORITIES, half: true, default: "p3" }, { name: "assignee_id", label: "Assignee", type: "select", options: who.options, blank: "Unassigned", half: true },
    { name: "detected_at", label: "Detected", type: "datetime", half: true, required: true, default: new Date().toISOString(), help: "In your local time." },
  ];
  return <RecordDialog open={open} onClose={onClose} title={record ? "Edit incident" : "New incident"} path="/incidents" fields={fields} record={record} refresh={TOUCHES} onSaved={onSaved} submit={record ? undefined : "Create incident"} wide />;
}

const over = (s: string) => s === "resolved" || s === "closed";
/** Changes an incident's status. Ending one records when and how, because reports use both. */
export function useIncidentStatus() {
  const refresh = useRefresh(), toast = useToast(), [ending, setEnding] = useState<{ i: Incident; to: string } | null>(null), [moving, setMoving] = useState<Record<string, string>>({});
  async function change(i: Incident, to: string) {
    if (to === i.status) return;
    if (over(to) && (!i.resolved_at || !i.resolution)) { setEnding({ i, to }); return; }
    setMoving((m) => ({ ...m, [i.id]: to }));
    try { await api(`/incidents/${i.id}`, { method: "PATCH", body: { status: to, ...(!over(to) && i.resolved_at ? { resolved_at: null } : {}) } }); toast(`${i.reference} moved to ${words(to).toLowerCase()}`); await refresh(...TOUCHES); }
    catch (e) { toast((e as Error).message, "crit"); }
    setMoving(({ [i.id]: _, ...rest }) => rest);
  }
  const dialog = <RecordDialog open={!!ending} onClose={() => setEnding(null)} title={ending?.to === "closed" ? "Close incident" : "Resolve incident"} description={ending && `${ending.i.reference} ${ending.i.title}`} path="/incidents" record={ending ? { ...ending.i, when: ending.i.resolved_at ?? new Date().toISOString() } : null}
    fields={[{ name: "resolution", label: "Resolution", type: "textarea", required: true, rows: 6, help: "What was found, what was done and what remains. Markdown works here." }, { name: "when", label: "Resolved", type: "datetime", half: true, required: true, help: "In your local time." }]}
    before={(b) => { const { when, ...rest } = b; return { ...rest, status: ending!.to, resolved_at: when ?? ending!.i.resolved_at ?? new Date().toISOString() }; }} refresh={TOUCHES} submit={ending?.to === "closed" ? "Close incident" : "Resolve incident"} />;
  return { change, dialog, statusOf: (i: Incident) => moving[i.id] ?? i.status };
}
