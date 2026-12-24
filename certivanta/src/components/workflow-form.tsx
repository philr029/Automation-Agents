"use client";
import { ArrowDown } from "lucide-react";
import { useState } from "react";
import { ActionForm, Input, type FormAction } from "./client";
/** Trigger, condition, steps, drawn as the chain it is. */
export function WorkflowForm({ action, triggers, steps, initial }: { action: FormAction; triggers: Record<string, string>; steps: Record<string, string>; initial?: { name: string; trigger: string; condition: { days?: number; severity?: string }; steps: string[] } }) {
  const [t, set] = useState(initial?.trigger ?? "evidence.expiring"), timed = ["evidence.expiring", "renewal.approaching", "policy.review_due"].includes(t), sev = t === "finding.created" ? [["major", "Major only"], ["minor", "Minor only"]] : t === "incident.reported" ? [["critical", "Critical only"], ["high", "High only"]] : null;
  const Arrow = () => <div className="grid place-items-center py-1 text-muted" aria-hidden><ArrowDown size={20} /></div>;
  return <ActionForm action={action} submit={initial ? "Save workflow" : "Create workflow"} className="grid max-w-xl gap-5"><Input name="name" label="Name" required defaultValue={initial?.name} />
    <div><div className="panel p-4"><label htmlFor="f-trigger" className="font-display font-medium">When this happens</label><select id="f-trigger" name="trigger" className="control mt-2" value={t} onChange={(e) => set(e.target.value)}>{Object.entries(triggers).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {(timed || sev) && <><Arrow /><div className="panel p-4">{timed ? <Input name="days" type="number" min={1} max={365} label="This many days before" defaultValue={initial?.condition.days ?? 30} /> : <><label htmlFor="f-severity" className="font-display font-medium">Only if</label><select id="f-severity" name="severity" className="control mt-2" defaultValue={initial?.condition.severity ?? ""}><option value="">Any severity</option>{sev!.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></>}</div></>}<Arrow />
      <fieldset className="panel p-4"><legend className="sr-only">Do these</legend><p className="mb-2 font-display font-medium">Do these, in order</p>{Object.entries(steps).filter(([k]) => (k !== "draft_report" || t === "assessment.submitted") && (k !== "create_project" || t === "renewal.approaching")).map(([k, l], i) => <label key={k} className="flex min-h-9 items-center gap-3"><input id={i ? undefined : "f-step"} type="checkbox" name="step" value={k} defaultChecked={initial?.steps.includes(k)} />{l}</label>)}</fieldset></div></ActionForm>;
}
