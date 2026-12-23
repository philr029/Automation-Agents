import type { Settings } from "@/domain/settings";
import { CATEGORIES, NON_SALES_CATEGORIES, type Category, type CrmContact, type CrmAccount, type CrmLead, type CrmOwner, type CrmTask, type EnquiryStatus, type Evidence, type Recommendation } from "@/domain/types";
import { nameSimilarity, normEmail, normPhone } from "@/lib/normalise";
import type { Scored } from "./scoring";

export type DecideInput = {
  now: Date;
  settings: Settings;
  enquiry: { ref: number; category: Category; submittedAt: Date; email?: string | null; phone?: string | null; contactName?: string | null; company?: string | null; department?: string | null; contactable: boolean; description?: string | null };
  crm: { available: boolean; reason?: string };
  match?: { lead: CrmLead; scored: Scored };
  /** A plausible lead below the auto-match threshold. */
  reviewCandidate?: { lead: CrmLead; scored: Scored };
  /** Other leads that also match this enquiry strongly and belong to no other enquiry. */
  duplicateLeads: CrmLead[];
  /** A lead for the same person that already accounts for a different enquiry. */
  claimedElsewhere?: { lead: CrmLead; byRef: number };
  /** An older lead for the same person, outside the matching window and not linked to another enquiry. */
  priorLead?: CrmLead;
  contact?: CrmContact; account?: CrmAccount;
  tasks: CrmTask[]; // regarding the matched lead, or the matched contact/account/prior lead
  owners: Map<string, CrmOwner>;
};
export type Decision = { status: EnquiryStatus; explanation: string; evidence: Evidence[]; recommendation: Recommendation; issues: EnquiryStatus[]; taskIds: string[]; ownerName?: string };

const ago = (now: Date, d: Date) => { const m = (now.getTime() - d.getTime()) / 60000; return m < 90 ? `${Math.round(m)} minutes` : m < 2880 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`; };
const leadEv = (l: CrmLead, label = "Dynamics lead"): Evidence => ({ label, detail: `${l.fullName ?? "(no name)"} · ${l.email ?? "no email"} · created ${l.createdOn.slice(0, 16).replace("T", " ")} UTC`, ref: l.id });

/** Steps 6–9 of the reconciliation procedure as one pure, testable function. */
export function decide(i: DecideInput): Decision {
  const { now, settings: st, enquiry: e } = i;
  const m = st.matching, ageMin = (now.getTime() - e.submittedAt.getTime()) / 60000;
  const evidence: Evidence[] = [];
  const done = (status: EnquiryStatus, explanation: string, recommendation: Recommendation, issues: EnquiryStatus[] = [], extra: Partial<Decision> = {}): Decision =>
    ({ status, explanation, evidence, recommendation, issues: issues.length ? issues : status === "successfully_reconciled" ? [] : [status], taskIds: [], ...extra });

  if (NON_SALES_CATEGORIES.includes(e.category)) {
    evidence.push({ label: "Classification", detail: CATEGORIES[e.category] });
    return done("not_a_sales_lead", `Classified as “${CATEGORIES[e.category]}”, so no Dynamics lead is expected.`, { action: "none", summary: "No CRM action needed. Reclassify if this is in fact a sales enquiry." });
  }
  if (e.category === "requires_manual_review")
    return done("requires_manual_review", "The content does not clearly indicate whether this is a sales enquiry. A person needs to classify it before it is checked against Dynamics.", { action: "review", summary: "Classify this enquiry." });
  if (!i.crm.available)
    return done("source_unavailable", `Dynamics 365 could not be checked: ${i.crm.reason ?? "no successful synchronisation"}. This enquiry is NOT confirmed as present or missing.`, { action: "none", summary: "Restore the Dynamics connection, then reconcile again." });

  if (i.match) {
    const { lead, scored } = i.match;
    evidence.push(leadEv(lead, "Matched Dynamics lead"), { label: "Why it matches", detail: `${scored.reasons.join("; ")} (confidence ${Math.round(scored.score * 100)}%)` });
    const issues: { status: EnquiryStatus; text: string; rec: Recommendation }[] = [];
    const owner = lead.ownerId ? i.owners.get(lead.ownerId) : undefined;

    if (i.duplicateLeads.length) {
      i.duplicateLeads.forEach((d) => evidence.push(leadEv(d, "Possible duplicate lead")));
      issues.push({ status: "potential_duplicate_lead", text: `${i.duplicateLeads.length + 1} Dynamics leads appear to record this one enquiry.`, rec: { action: "review", summary: "Review the leads in Dynamics and merge there if they are duplicates. LeadFlow never merges or deletes CRM records." } });
    }
    const mism: string[] = [];
    if (normEmail(e.email) && normEmail(lead.email) !== normEmail(e.email)) mism.push(`email (source “${e.email}”, Dynamics “${lead.email ?? "empty"}”)`);
    const ep = normPhone(e.phone);
    if (ep && ep !== normPhone(lead.phone) && ep !== normPhone(lead.mobile)) mism.push(`telephone (source “${e.phone}”, Dynamics “${lead.phone ?? lead.mobile ?? "empty"}”)`);
    if (e.company && lead.company && nameSimilarity(e.company, lead.company) < 0.5) mism.push(`company (source “${e.company}”, Dynamics “${lead.company}”)`);
    if (e.company && !lead.company) mism.push(`company (source “${e.company}”, Dynamics empty)`);
    if (mism.length) {
      evidence.push({ label: "Field differences", detail: mism.join("; ") });
      issues.push({ status: "incorrect_field_mapping", text: `The lead does not carry the submitted ${mism.map((x) => x.split(" ")[0]).join(", ")}.`, rec: { action: "review", summary: "Correct the lead in Dynamics and check the form-to-CRM field mapping." } });
    }
    const unassigned = !lead.ownerId || st.crm.unassignedOwnerIds.includes(lead.ownerId) || owner?.disabled;
    if (unassigned) {
      evidence.push({ label: "Lead owner", detail: owner ? `${owner.name}${owner.disabled ? " (disabled account)" : " (integration / default owner)"}` : "none" });
      issues.push({ status: "unassigned_lead", text: `The lead is ${owner ? `still owned by ${owner.name}` : "not owned by anyone"}, so no salesperson is responsible for it.`, rec: { action: "assign_owner", summary: "Assign the lead to a salesperson.", params: { department: e.department } } });
    } else if (e.department && st.crm.departmentOwners[e.department]?.length && !st.crm.departmentOwners[e.department].includes(lead.ownerId!)) {
      evidence.push({ label: "Lead owner", detail: `${owner?.name ?? lead.ownerId} — not one of the configured owners for ${e.department}` });
      issues.push({ status: "incorrect_assignment", text: `This is a ${e.department} enquiry but the lead is owned by ${owner?.name ?? "an owner outside that department"}.`, rec: { action: "assign_owner", summary: `Reassign to a ${e.department} owner.`, params: { department: e.department, allowedOwnerIds: st.crm.departmentOwners[e.department] } } });
    }
    const tasks = i.tasks.filter((t) => t.state !== "canceled");
    const leadAgeMin = (now.getTime() - new Date(lead.createdOn).getTime()) / 60000;
    let awaitingTask = false;
    if (!tasks.length && lead.state === "open") {
      if (leadAgeMin < m.taskGraceMinutes) awaitingTask = true;
      else issues.push({ status: "missing_dynamics_task", text: `The lead has existed for ${ago(now, new Date(lead.createdOn))} with no follow-up task.`, rec: { action: "create_task", summary: "Create a follow-up task regarding the lead.", params: { regardingType: "lead", regardingId: lead.id } } });
    }
    const overdue = tasks.filter((t) => t.state === "open" && t.scheduledEnd && new Date(t.scheduledEnd) < now);
    if (overdue.length) {
      overdue.forEach((t) => evidence.push({ label: "Overdue task", detail: `“${t.subject ?? "(no subject)"}” was due ${t.scheduledEnd!.slice(0, 16).replace("T", " ")} UTC (${ago(now, new Date(t.scheduledEnd!))} ago)`, ref: t.id }));
      issues.push({ status: "overdue_follow_up", text: `${overdue.length} follow-up task${overdue.length > 1 ? "s are" : " is"} past the due date and still open.`, rec: { action: "escalate", summary: "Escalate to the lead owner's manager.", params: { taskIds: overdue.map((t) => t.id) } } });
    }
    if (tasks.length) evidence.push({ label: "Dynamics tasks", detail: tasks.map((t) => `“${t.subject ?? "(no subject)"}” (${t.state})`).join(", ") });
    const extra = { taskIds: tasks.map((t) => t.id), ownerName: owner?.name };
    if (issues.length) return done(issues[0].status, issues.map((x) => x.text).join(" "), issues[0].rec, issues.map((x) => x.status), extra);
    if (awaitingTask) return done("awaiting_processing", `Lead found; no task yet, but the lead is only ${ago(now, new Date(lead.createdOn))} old (grace period ${m.taskGraceMinutes} min).`, { action: "none", summary: "Will be re-checked automatically." }, [], extra);
    return done("successfully_reconciled", `Recorded in Dynamics as a lead owned by ${owner?.name ?? "an assigned owner"}${tasks.length ? ` with ${tasks.length} follow-up task${tasks.length > 1 ? "s" : ""}` : " (lead already closed, no open task needed)"}.`, { action: "none", summary: "Nothing to do." }, [], extra);
  }

  // ---- No lead accounts for this enquiry ----
  if (!e.contactable) {
    return done("incomplete_information", "The submission has no usable email address or telephone number, so it cannot be matched to Dynamics or followed up.", { action: "review", summary: "Check the original submission; close if it cannot be actioned." });
  }
  const existing = i.contact ?? i.account ?? i.priorLead;
  if (existing) {
    const label = i.contact ? `contact ${i.contact.fullName ?? ""}` : i.account ? `account ${i.account.name ?? ""}` : `an earlier lead (${i.priorLead!.createdOn.slice(0, 10)})`;
    evidence.push(i.priorLead && !i.contact && !i.account ? leadEv(i.priorLead, "Earlier lead for the same person") : { label: "Existing Dynamics record", detail: label.trim(), ref: (i.contact ?? i.account)!.id });
    const regarding = i.contact ? { regardingType: "contact", regardingId: i.contact.id } : i.account ? { regardingType: "account", regardingId: i.account.id } : { regardingType: "lead", regardingId: i.priorLead!.id };
    const followUps = i.tasks.filter((t) => t.state !== "canceled" && new Date(t.createdOn) >= new Date(e.submittedAt.getTime() - m.crmWindowHoursBefore * 3600_000));
    if (followUps.length) {
      evidence.push({ label: "Follow-up activity", detail: followUps.map((t) => `“${t.subject ?? ""}” (${t.state})`).join(", ") });
      return done("existing_customer_enquiry", `From an existing customer (${label.trim()}); a follow-up task was created after the enquiry, so no new lead is required.`, { action: "none", summary: "Nothing to do." }, [], { taskIds: followUps.map((t) => t.id) });
    }
    if (ageMin < m.processingGraceMinutes) return done("awaiting_processing", `From an existing customer (${label.trim()}); received ${ago(now, e.submittedAt)} ago, inside the ${m.processingGraceMinutes}-minute processing allowance.`, { action: "none", summary: "Will be re-checked automatically." });
    return done("missing_dynamics_task", `From an existing customer (${label.trim()}), but nothing in Dynamics shows this enquiry being followed up: no lead and no task since it arrived ${ago(now, e.submittedAt)} ago.`, { action: "create_task", summary: "Create a follow-up task on the existing record rather than a new lead.", params: regarding }, ["missing_dynamics_task", "existing_customer_enquiry"]);
  }
  if (i.reviewCandidate) {
    const { lead, scored } = i.reviewCandidate;
    evidence.push(leadEv(lead, "Possible Dynamics lead"), { label: "Why it is uncertain", detail: `${scored.reasons.join("; ")} (confidence ${Math.round(scored.score * 100)}%, below the ${Math.round(m.crmMatchThreshold * 100)}% needed)` });
    return done("requires_manual_review", "A Dynamics lead might record this enquiry, but the evidence is not strong enough to be sure.", { action: "review", summary: "Confirm whether the lead shown is this enquiry." });
  }
  if (i.claimedElsewhere) evidence.push(leadEv(i.claimedElsewhere.lead, `Lead for the same person (already accounts for ENQ-${i.claimedElsewhere.byRef})`));
  if (ageMin < m.processingGraceMinutes)
    return done("awaiting_processing", `Received ${ago(now, e.submittedAt)} ago; Dynamics is allowed ${m.processingGraceMinutes} minutes to create the lead before this is reported as missing.`, { action: "none", summary: "Will be re-checked automatically." });
  evidence.push({ label: "Dynamics search", detail: `No lead with this email, telephone, name/company or source identifier created between ${m.crmWindowHoursBefore} h before and ${m.crmWindowHoursAfter} h after the enquiry.` });
  return done("missing_dynamics_record",
    i.claimedElsewhere
      ? `No Dynamics lead records this enquiry. The same person has a lead, but it belongs to their earlier enquiry ENQ-${i.claimedElsewhere.byRef}; this is a separate request received ${ago(now, e.submittedAt)} ago.`
      : `No Dynamics lead, contact or account matches this enquiry, received ${ago(now, e.submittedAt)} ago.`,
    i.claimedElsewhere
      ? { action: "create_task", summary: "Add a follow-up task to the person's existing lead, or create a new lead if this is a separate opportunity.", params: { regardingType: "lead", regardingId: i.claimedElsewhere.lead.id } }
      : { action: "create_lead", summary: "Create a Dynamics lead from this enquiry." });
}
