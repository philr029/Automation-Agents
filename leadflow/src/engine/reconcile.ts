import { and, eq, gte, inArray, isNull, lte, notInArray, or, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { type Db, schema } from "@/db/client";
import type { Category, CrmAccount, CrmContact, CrmLead, CrmOwner, CrmTask, EnquiryStatus, ValidationFinding } from "@/domain/types";
import { getSettings, audit } from "@/lib/store";
import { normName, validateContact } from "@/lib/normalise";
import { decide } from "./decide";
import { evaluateValidationRules } from "./validationRules";
import { scoreLead, type Scored } from "./scoring";

const { enquiries, sourceEvents, eventRefs, crmRecords, sources } = schema;
export type ReconcileSummary = { examined: number; changed: number; byStatus: Record<string, number>; crmAvailable: boolean };

export async function crmAvailability(db: Db, now: Date): Promise<{ available: boolean; reason?: string }> {
  const [crm] = await db.select().from(sources).where(and(eq(sources.kind, "dataverse"), eq(sources.enabled, true)));
  if (!crm) return { available: false, reason: "no Dynamics 365 connection is configured" };
  const st = await getSettings(db);
  if (!crm.lastSuccessAt) return { available: false, reason: crm.lastError ?? "Dynamics has never synchronised successfully" };
  const ageMin = (now.getTime() - crm.lastSuccessAt.getTime()) / 60000;
  if (crm.status === "failed" && ageMin > st.crm.staleAfterMinutes) return { available: false, reason: `the Dynamics connection is failing (${crm.lastError ?? "unknown error"}); last good data is ${Math.round(ageMin)} minutes old` };
  if (ageMin > st.crm.staleAfterMinutes) return { available: false, reason: `Dynamics data is ${Math.round(ageMin)} minutes old (limit ${st.crm.staleAfterMinutes})` };
  return { available: true };
}

/**
 * Steps 5–10 for a set of enquiries. Runs as a batch so that each Dynamics lead can account for at
 * most one enquiry: pairs are assigned best-score-first, which is what stops a repeat customer's
 * second enquiry from being "reconciled" against the lead created for their first.
 */
export async function reconcile(db: Db, opts: { ids?: string[]; from?: Date; to?: Date; actor?: string; now?: Date } = {}): Promise<ReconcileSummary> {
  const now = opts.now ?? new Date(), st = await getSettings(db), m = st.matching;
  const crm = await crmAvailability(db, now);
  const where = [isNull(enquiries.resolvedAt)];
  if (opts.ids) { if (!opts.ids.length) return { examined: 0, changed: 0, byStatus: {}, crmAvailable: crm.available }; where.push(inArray(enquiries.id, opts.ids)); }
  if (opts.from) where.push(gte(enquiries.submittedAt, opts.from));
  if (opts.to) where.push(lte(enquiries.submittedAt, opts.to));
  const batch = await db.select().from(enquiries).where(and(...where)).orderBy(enquiries.submittedAt);
  const summary: ReconcileSummary = { examined: batch.length, changed: 0, byStatus: {}, crmAvailable: crm.available };
  if (!batch.length) return summary;
  const ids = batch.map((e) => e.id);

  const evs = await db.select().from(sourceEvents).where(inArray(sourceEvents.enquiryId, ids));
  const refs = await db.select().from(eventRefs).where(inArray(eventRefs.enquiryId, ids));
  const refValues = new Map<string, string[]>();
  for (const e of evs) refValues.set(e.enquiryId!, [...(refValues.get(e.enquiryId!) ?? []), e.sourceRecordId]);
  for (const r of refs) refValues.set(r.enquiryId, [...(refValues.get(r.enquiryId) ?? []), r.value, r.value.split(":").pop()!]);

  // ---- candidate Dynamics rows (indexed lookups, not a table scan) ----
  const emails = [...new Set(batch.map((e) => e.emailNorm).filter(Boolean))] as string[];
  const phones = [...new Set(batch.map((e) => e.phoneNorm).filter(Boolean))] as string[];
  const names = [...new Set(batch.map((e) => normName(e.contactName)).filter(Boolean))] as string[];
  const allRefs = [...new Set([...refValues.values()].flat())];
  const any = (col: AnyPgColumn, vals: string[]) => (vals.length ? inArray(col, vals) : sql`false`);
  const rows = crm.available ? await db.select().from(crmRecords).where(and(inArray(crmRecords.entity, ["lead", "contact", "account"]),
    or(any(crmRecords.emailNorm, emails), any(crmRecords.phoneNorm, phones), any(crmRecords.nameNorm, names), any(crmRecords.sourceRef, allRefs), any(crmRecords.id, allRefs)))) : [];
  const leads = rows.filter((r) => r.entity === "lead").map((r) => r.data as unknown as CrmLead);
  const contacts = rows.filter((r) => r.entity === "contact").map((r) => r.data as unknown as CrmContact);
  const accounts = rows.filter((r) => r.entity === "account").map((r) => r.data as unknown as CrmAccount);
  const owners = new Map((await db.select().from(crmRecords).where(eq(crmRecords.entity, "owner"))).map((r) => [r.id, r.data as unknown as CrmOwner]));

  // Leads already accounting for enquiries outside this batch are not available to it.
  const leadIds = leads.map((l) => l.id);
  const outside = leadIds.length ? await db.select({ leadId: enquiries.dynamicsLeadId, ref: enquiries.ref }).from(enquiries)
    .where(and(inArray(enquiries.dynamicsLeadId, leadIds), notInArray(enquiries.id, ids))) : [];
  const claimedBy = new Map<string, number>(outside.map((o) => [o.leadId!, o.ref]));

  type Pair = { enqId: string; lead: CrmLead; scored: Scored };
  const pairs: Pair[] = [];
  for (const e of batch) for (const lead of leads) {
    const scored = scoreLead({ ...e, refValues: refValues.get(e.id) ?? [] }, lead, m);
    if (scored.score > 0 || scored.identity) pairs.push({ enqId: e.id, lead, scored });
  }
  // Best first; ties go to the enquiry whose time is closest to the lead's creation.
  const t = new Map(batch.map((e) => [e.id, e.submittedAt.getTime()]));
  pairs.sort((a, b) => b.scored.score - a.scored.score || Math.abs(new Date(a.lead.createdOn).getTime() - t.get(a.enqId)!) - Math.abs(new Date(b.lead.createdOn).getTime() - t.get(b.enqId)!));
  const assigned = new Map<string, Pair>(), leadTaken = new Map<string, string>();
  for (const p of pairs) {
    if (p.scored.score < m.crmMatchThreshold) break;
    if (assigned.has(p.enqId) || leadTaken.has(p.lead.id) || (claimedBy.has(p.lead.id) && !p.scored.exact)) continue;
    assigned.set(p.enqId, p); leadTaken.set(p.lead.id, p.enqId);
  }
  const refOf = new Map(batch.map((e) => [e.id, e.ref]));

  // ---- tasks regarding any record we might cite ----
  const regardingIds = [...new Set([...leadIds, ...contacts.map((c) => c.id), ...accounts.map((a) => a.id)])];
  const taskRows = regardingIds.length && crm.available ? await db.select().from(crmRecords).where(and(eq(crmRecords.entity, "task"), inArray(crmRecords.regardingId, regardingIds))) : [];
  const tasksFor = (id?: string) => (id ? taskRows.filter((r) => r.regardingId === id).map((r) => r.data as unknown as CrmTask) : []);

  // Context for flags that depend on other sources.
  const srcRows = await db.select().from(sources);
  const srcById = new Map(srcRows.map((s) => [s.id, s]));
  const mailHealthy = srcRows.some((s) => s.kind === "graph_mail" && s.enabled && s.status === "healthy");

  for (const e of batch) {
    const mine = pairs.filter((p) => p.enqId === e.id);
    const match = assigned.get(e.id);
    const free = (p: Pair) => !leadTaken.has(p.lead.id) && !claimedBy.has(p.lead.id);
    const duplicateLeads = match ? mine.filter((p) => p !== match && p.scored.score >= m.crmMatchThreshold && free(p)).map((p) => p.lead) : [];
    const reviewCandidate = match ? undefined : mine.find((p) => p.scored.score >= m.crmReviewThreshold && p.scored.inWindow && free(p));
    const elsewhere = match ? undefined : mine.find((p) => p.scored.identity && (leadTaken.has(p.lead.id) || claimedBy.has(p.lead.id)));
    const prior = match || reviewCandidate ? undefined : mine.find((p) => p.scored.identity && !p.scored.inWindow && free(p) && new Date(p.lead.createdOn) < e.submittedAt);
    const contact = contacts.find((c) => e.emailNorm && c.email?.toLowerCase() === e.emailNorm);
    const account = contact ? undefined : accounts.find((a) => e.emailNorm && a.email?.toLowerCase() === e.emailNorm);
    const builtIn = validateContact({ name: e.contactName, email: e.email, phone: e.phone, description: e.description });
    const custom = evaluateValidationRules(st.validation.rules, e, now, e.validation);
    const validation: ValidationFinding[] = [...builtIn, ...custom];
    const contactable = builtIn.find((v) => v.field === "contactable")!.ok;
    let category = e.category as Category;
    if (category === "new_sales_enquiry" && (contact || account) && !match) category = "existing_customer_enquiry";

    const d = decide({
      now, settings: st, crm,
      enquiry: { ...e, category, contactable },
      match, reviewCandidate, duplicateLeads,
      claimedElsewhere: elsewhere ? { lead: elsewhere.lead, byRef: claimedBy.get(elsewhere.lead.id) ?? refOf.get(leadTaken.get(elsewhere.lead.id)!)! } : undefined,
      priorLead: prior?.lead, contact, account,
      tasks: tasksFor(match?.lead.id ?? contact?.id ?? account?.id ?? prior?.lead.id), owners,
    });

    // Secondary observations that do not change the headline status.
    const mineEvs = evs.filter((x) => x.enquiryId === e.id);
    const flags = new Set<string>(e.flags.filter((f) => f === "possible_duplicate"));
    const ageMin = (now.getTime() - e.submittedAt.getTime()) / 60000;
    const expectsMail = mineEvs.some((x) => x.ingestionChannel !== "graph_mail" && String(srcById.get(x.sourceId)?.config.expectsEmailNotification) === "true");
    if (expectsMail && mailHealthy && ageMin > m.processingGraceMinutes && !mineEvs.some((x) => x.ingestionChannel === "graph_mail")) flags.add("no_email_notification");
    if (mineEvs.some((x) => (x.data.meta as Record<string, unknown> | undefined)?.mailFailed)) flags.add("mail_failed");
    if (mineEvs.some((x) => x.role === "primary" && (x.data.extraction?.confidence ?? 1) < 0.6)) flags.add("low_extraction_confidence");
    if (e.email && !builtIn.find((v) => v.field === "email")!.ok) flags.add("invalid_email");
    if (e.phone && !builtIn.find((v) => v.field === "phone")!.ok) flags.add("invalid_phone");
    // Custom rules flag the enquiry for the Validation Centre; they never change its reconciliation status.
    if (custom.some((v) => !v.ok && v.severity !== "info")) flags.add("validation_rule_failed");
    for (const s of d.issues) if (s !== d.status) flags.add(`also:${s}`);
    if (flags.has("no_email_notification")) d.evidence.push({ label: "Email notification", detail: "The form submission is stored on the website but no notification email reached the monitored mailbox." });
    if (flags.has("mail_failed")) d.evidence.push({ label: "Website mail status", detail: "Contact Form 7 reported that sending the notification email failed." });

    summary.byStatus[d.status] = (summary.byStatus[d.status] ?? 0) + 1;
    const changed = d.status !== e.status || (match?.lead.id ?? null) !== e.dynamicsLeadId;
    await db.update(enquiries).set({
      status: d.status, explanation: d.explanation, evidence: d.evidence, recommendation: d.recommendation, flags: [...flags], validation,
      category, matchConfidence: match?.scored.score ?? reviewCandidate?.scored.score ?? null,
      dynamicsLeadId: match?.lead.id ?? null, dynamicsContactId: contact?.id ?? null, dynamicsAccountId: account?.id ?? contact?.accountId ?? null,
      dynamicsTaskIds: d.taskIds, assignedOwner: d.ownerName ?? null, lastReconciledAt: now,
      firstReconciledOkAt: e.firstReconciledOkAt ?? (d.status === "successfully_reconciled" || d.status === "existing_customer_enquiry" ? now : null),
      everMissingAt: e.everMissingAt ?? (d.status === "missing_dynamics_record" || d.status === "missing_dynamics_task" ? now : null),
    }).where(eq(enquiries.id, e.id));
    if (changed) {
      summary.changed++;
      await audit(db, opts.actor ?? "system:reconciler", "enquiry.status_changed", { type: "enquiry", id: e.id }, { ref: e.ref, from: e.status, to: d.status as EnquiryStatus, leadId: match?.lead.id, confidence: match?.scored.score, explanation: d.explanation });
    }
  }
  return summary;
}
