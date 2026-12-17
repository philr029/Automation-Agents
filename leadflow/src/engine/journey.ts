import type { CrmLead, CrmTask } from "@/domain/types";
import type { SlaResult } from "./sla";

/**
 * observed = a timestamp a system recorded; inferred = deduced by LeadFlow, with the reasoning shown;
 * expected = a target that has not happened yet; missing = a target that passed without the step happening.
 */
export type JourneyKind = "observed" | "inferred" | "expected" | "missing";
export type JourneyStep = { key: string; at?: string; label: string; detail: string; kind: JourneyKind; source: string };

export type JourneyInput = {
  enquiry: { submittedAt: Date; ingestedAt: Date; resolvedAt?: Date | null; resolvedBy?: string | null; resolution?: string | null; firstReconciledOkAt?: Date | null; everMissingAt?: Date | null; assignedOwner?: string | null; inferred: string[] };
  events: { id: string; occurredAt: Date; receivedAt?: Date | null; role: string; ingestionChannel: string; sourceName: string }[];
  lead?: CrmLead; tasks: CrmTask[];
  ownerName?: string;
  actions: { id: string; type: string; status: string; createdAt: Date; decidedAt?: Date | null; decidedBy?: string | null; executedAt?: Date | null }[];
  sla?: SlaResult | null;
};

/** One enquiry's path from submission to follow-up, in time order. Pure. */
export function buildJourney(i: JourneyInput): JourneyStep[] {
  const { enquiry: e } = i, steps: JourneyStep[] = [];
  const iso = (d: Date | string) => new Date(d).toISOString();
  const primary = i.events.find((x) => x.role === "primary") ?? i.events[0];
  const timeInferred = e.inferred.includes("submittedAt");
  steps.push({ key: "submitted", at: iso(e.submittedAt), label: "Enquiry submitted", kind: timeInferred ? "inferred" : "observed", source: primary?.sourceName ?? "source",
    detail: timeInferred ? "The source gave no submission time; the time the notification arrived is used instead." : `Time recorded by ${primary?.sourceName ?? "the source"}.` });
  for (const ev of i.events) {
    if (ev !== primary) steps.push({ key: `event:${ev.id}`, at: iso(ev.occurredAt), label: ev.ingestionChannel === "graph_mail" ? "Notification email received" : "Also recorded by another channel", kind: "observed", source: ev.sourceName, detail: `${ev.sourceName} (${ev.ingestionChannel}); grouped with the original submission.` });
  }
  steps.push({ key: "ingested", at: iso(e.ingestedAt), label: "Picked up by LeadFlow", kind: "observed", source: "LeadFlow", detail: "First time a connector delivered this enquiry." });

  const lm = i.sla?.milestones.find((m) => m.key === "lead"), tm = i.sla?.milestones.find((m) => m.key === "task");
  if (i.lead) {
    steps.push({ key: "lead", at: iso(i.lead.createdOn), label: "Lead created in Dynamics", kind: "observed", source: "Dynamics 365", detail: `Lead ${i.lead.fullName ?? ""} (created-on time from Dataverse).${lm ? ` ${lm.note}` : ""}`.trim() });
    steps.push({ key: "owner", label: i.ownerName ? `Owned by ${i.ownerName}` : "No owner", kind: "inferred", source: "Dynamics 365",
      detail: "The latest Dynamics data shows the current owner only; it does not say when ownership was assigned, so this step has no time." });
  } else if (lm && lm.state !== "not_applicable") {
    steps.push({ key: "lead", at: lm.dueAt, label: "Lead expected in Dynamics", kind: lm.state === "breached" ? "missing" : "expected", source: `SLA policy “${i.sla!.policyName}”`, detail: lm.note });
  }
  const tasks = i.tasks.filter((t) => t.state !== "canceled").sort((a, b) => a.createdOn.localeCompare(b.createdOn));
  for (const t of tasks) {
    steps.push({ key: `task:${t.id}`, at: iso(t.createdOn), label: "Follow-up task created", kind: "observed", source: "Dynamics 365", detail: `“${t.subject ?? "(no subject)"}”` });
    if (t.completedOn) steps.push({ key: `task-done:${t.id}`, at: iso(t.completedOn), label: "Follow-up task completed", kind: "observed", source: "Dynamics 365", detail: `“${t.subject ?? "(no subject)"}”` });
    else if (t.state === "open" && t.scheduledEnd) steps.push({ key: `task-due:${t.id}`, at: iso(t.scheduledEnd), label: "Follow-up task due", kind: "expected", source: "Dynamics 365", detail: `“${t.subject ?? "(no subject)"}” is still open.` });
  }
  if (!tasks.length && tm && tm.state !== "not_applicable")
    steps.push({ key: "task", at: tm.dueAt, label: "Follow-up task expected", kind: tm.state === "breached" ? "missing" : "expected", source: `SLA policy “${i.sla!.policyName}”`, detail: tm.note });

  if (e.everMissingAt) steps.push({ key: "flagged", at: iso(e.everMissingAt), label: "Flagged as missing from Dynamics", kind: "observed", source: "LeadFlow", detail: "Reconciliation found no lead or follow-up for this enquiry." });
  for (const a of i.actions) {
    const what = a.type.replaceAll("_", " ");
    steps.push({ key: `proposed:${a.id}`, at: iso(a.createdAt), label: `Proposed: ${what}`, kind: "observed", source: "LeadFlow", detail: "Recommended by an automation rule; nothing was changed." });
    if (a.decidedAt) steps.push({ key: `decided:${a.id}`, at: iso(a.decidedAt), label: `${a.status === "rejected" ? "Rejected" : "Approved"}: ${what}`, kind: "observed", source: "LeadFlow", detail: `Decided by ${a.decidedBy ?? "a reviewer"}.` });
    if (a.executedAt) steps.push({ key: `executed:${a.id}`, at: iso(a.executedAt), label: `Carried out: ${what}`, kind: "observed", source: "LeadFlow", detail: "Recorded in the audit log." });
  }
  if (e.firstReconciledOkAt) steps.push({ key: "reconciled", at: iso(e.firstReconciledOkAt), label: e.everMissingAt ? "Recovered: now accounted for in Dynamics" : "Confirmed as accounted for in Dynamics", kind: "observed", source: "LeadFlow", detail: "Time of the reconciliation run that first confirmed it; the Dynamics record itself may be earlier." });
  if (e.resolvedAt) steps.push({ key: "resolved", at: iso(e.resolvedAt), label: `Closed by ${e.resolvedBy ?? "a reviewer"}`, kind: "observed", source: "LeadFlow", detail: (e.resolution ?? "").replaceAll("_", " ") });

  // Steps without a time (ownership) sit directly after the step they depend on.
  const timed = steps.filter((s) => s.at).sort((a, b) => a.at!.localeCompare(b.at!));
  for (const s of steps.filter((x) => !x.at)) { const after = timed.findIndex((t) => t.key === "lead"); timed.splice(after + 1, 0, s); }
  return timed;
}
