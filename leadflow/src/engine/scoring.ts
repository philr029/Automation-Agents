import type { Settings } from "@/domain/settings";
import type { CrmLead } from "@/domain/types";
import { contentSimilarity, minutesBetween, nameSimilarity, normEmail, normPhone } from "@/lib/normalise";

export type Scored = { score: number; reasons: string[]; exact: boolean; identity: boolean; inWindow: boolean };
const round = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;

type EventLike = { emailNorm?: string | null; phoneNorm?: string | null; occurredAt: Date; description?: string | null; website?: string | null; formName?: string | null; refs?: Record<string, string> };
type EnquiryLike = { emailNorm?: string | null; phoneNorm?: string | null; submittedAt: Date; description?: string | null; website?: string | null; formName?: string | null; refs: Record<string, string>[] };

/**
 * Does this source event describe an enquiry we already hold?
 * A shared identifier is conclusive. Otherwise the same person AND a close timestamp are both
 * required, and the wording decides: the same customer writing twice about different things
 * scores low and stays a separate enquiry.
 */
export function scoreEventToEnquiry(ev: EventLike, enq: EnquiryLike, m: Settings["matching"]): Scored {
  for (const [k, v] of Object.entries(ev.refs ?? {}))
    if (enq.refs.some((r) => r[k] === v)) return { score: 1, reasons: [`shares identifier ${k}=${v}`], exact: true, identity: true, inWindow: true };
  const reasons: string[] = [];
  let score = 0;
  const email = !!ev.emailNorm && ev.emailNorm === enq.emailNorm, phone = !!ev.phoneNorm && ev.phoneNorm === enq.phoneNorm;
  if (email) { score += 0.45; reasons.push("same email address"); }
  if (phone) { score += email ? 0.1 : 0.35; reasons.push("same telephone number"); }
  const mins = minutesBetween(ev.occurredAt, enq.submittedAt), inWindow = mins <= m.correlationWindowMinutes;
  if (!(email || phone) || !inWindow) return { score: 0, reasons: [], exact: false, identity: email || phone, inWindow };
  score += mins <= 10 ? 0.25 : 0.15;
  reasons.push(`received ${Math.round(mins)} min apart`);
  const sim = contentSimilarity(ev.description, enq.description);
  if (sim != null) {
    if (sim >= 0.75) { score += 0.3; reasons.push(`wording ${Math.round(sim * 100)}% the same`); }
    else if (sim >= 0.5) { score += 0.2; reasons.push(`wording ${Math.round(sim * 100)}% similar`); }
    else if (sim < 0.3) { score -= 0.15; reasons.push(`different wording (${Math.round(sim * 100)}% overlap) — likely a separate enquiry`); }
  }
  if (ev.formName && enq.formName && ev.formName !== enq.formName) { score -= 0.05; reasons.push("different form"); }
  return { score: round(score), reasons, exact: false, identity: true, inWindow };
}

type EnquiryForCrm = { id: string; email?: string | null; phone?: string | null; contactName?: string | null; company?: string | null; description?: string | null; submittedAt: Date; refValues: string[] };

/**
 * Does this Dynamics lead record this enquiry?
 * Exact identifiers win outright. Otherwise identity (email / phone / name+company) must be backed
 * by the lead being created around the time of the enquiry: an email match alone never reconciles,
 * because the same customer can legitimately enquire many times.
 */
export function scoreLead(enq: EnquiryForCrm, lead: CrmLead, m: Settings["matching"]): Scored {
  if (lead.sourceRef && enq.refValues.includes(lead.sourceRef)) return { score: 1, reasons: [`lead carries source identifier ${lead.sourceRef}`], exact: true, identity: true, inWindow: true };
  if (enq.refValues.includes(lead.id)) return { score: 1, reasons: ["source record references this lead id"], exact: true, identity: true, inWindow: true };
  const reasons: string[] = [];
  let score = 0;
  const email = !!normEmail(enq.email) && normEmail(enq.email) === normEmail(lead.email);
  const ep = normPhone(enq.phone), phone = !!ep && (ep === normPhone(lead.phone) || ep === normPhone(lead.mobile));
  const name = nameSimilarity(enq.contactName, lead.fullName) >= 0.8, company = nameSimilarity(enq.company, lead.company) >= 0.8;
  if (email) { score += 0.4; reasons.push("email address matches"); }
  if (phone) { score += 0.2; reasons.push("telephone number matches"); }
  if (name) { score += 0.1; reasons.push("contact name matches"); }
  if (company) { score += 0.1; reasons.push("company matches"); }
  const identity = email || phone || (name && company);
  if (!identity) return { score: 0, reasons: [], exact: false, identity: false, inWindow: false };
  const hrs = (new Date(lead.createdOn).getTime() - enq.submittedAt.getTime()) / 3600_000;
  const inWindow = hrs >= -m.crmWindowHoursBefore && hrs <= m.crmWindowHoursAfter;
  if (inWindow) {
    score += Math.abs(hrs) <= 2 ? 0.25 : Math.abs(hrs) <= 24 ? 0.2 : 0.12;
    reasons.push(`lead created ${hrs >= 0 ? `${fmtH(hrs)} after` : `${fmtH(-hrs)} before`} the enquiry`);
  } else reasons.push(`lead created ${fmtH(Math.abs(hrs))} ${hrs < 0 ? "before" : "after"} the enquiry — outside the matching window`);
  const sim = contentSimilarity(enq.description, `${lead.subject ?? ""} ${lead.description ?? ""}`);
  if (sim != null && sim >= 0.5) { score += 0.15; reasons.push("lead description resembles the enquiry"); }
  // Without time proximity the best this can be is "same customer", never "same enquiry".
  if (!inWindow) score = Math.min(score, m.crmReviewThreshold - 0.01);
  return { score: round(score), reasons, exact: false, identity, inWindow };
}
const fmtH = (h: number) => (h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`);
