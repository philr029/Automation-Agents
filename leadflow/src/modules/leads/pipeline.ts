/**
 * Lead pipeline steps shared by workflow nodes, agent tools and the Testing Centre.
 * Deterministic and explainable: each function returns its reasons. Nothing here writes to Dynamics.
 */
import { and, eq, gte, ne, or, sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import type { Settings } from "@/domain/settings";
import { NON_SALES_CATEGORIES, type Category, type CrmLead } from "@/domain/types";
import { classifyText } from "@/engine/classify";
import { contentSimilarity, nameSimilarity, normEmail, normPhone, validateContact } from "@/lib/normalise";

const { enquiries, crmRecords } = schema;
export type Enquiry = typeof enquiries.$inferSelect;
export type LeadLike = Pick<Enquiry, "contactName" | "email" | "phone" | "company" | "description" | "formName" | "originalSource" | "category"> & { id?: string; submittedAt?: Date; emailNorm?: string | null; phoneNorm?: string | null };

/** Contact details found in free text. Every value is copied from the text, so nothing can be invented. */
export function extractLead(text: string) {
  const t = text.slice(0, 20_000);
  const line = (re: RegExp) => t.match(re)?.[1]?.trim().slice(0, 160) || undefined;
  const email = normEmail(t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)?.[0]);
  const phoneRaw = line(/^(?:phone|tel|telephone|mobile)(?: number)?\s*[:\-]\s*(.+)$/im) ?? t.match(/(?:\+44\s?\d{2,4}|\(?0\d{2,4}\)?)[\s-]?\d{3,4}[\s-]?\d{3,4}/)?.[0];
  const phone = normPhone(phoneRaw) ? phoneRaw : undefined;
  // Labelled fields first; otherwise a self-introduction ("I'm Priya Shah from Northwind Logistics").
  const intro = t.match(/\b(?:I am|I'm|I’m|my name is|this is)\s+([A-Z][a-zA-Z'’-]+(?:\s+[A-Z][a-zA-Z'’-]+){1,2})(?:\s+(?:from|at|of)\s+([A-Z][\w&'’-]*(?:\s+[A-Z][\w&'’-]*){0,3}))?/);
  const name = line(/^(?:name|full name|from|contact)\s*[:\-]\s*([^<\n@]{2,80}?)(?:\s*<|$)/im) ?? intro?.[1];
  const company = line(/^(?:company|organisation|organization|business)(?: name)?\s*[:\-]\s*(.+)$/im) ?? intro?.[2];
  const found = [name, email, phone, company].filter(Boolean).length;
  return { contact: { name, email, phone, company }, method: "heuristic" as const, confidence: Math.round((0.3 + 0.15 * found) * 100) / 100, missing: Object.entries({ name, email, phone, company }).filter(([, v]) => !v).map(([k]) => k) };
}

export const classifyLead = (e: Pick<LeadLike, "description" | "formName">) => classifyText({ subject: e.formName ?? undefined, body: e.description ?? "" });

export function validateLead(e: Pick<LeadLike, "contactName" | "email" | "phone" | "description">) {
  const checks = validateContact({ name: e.contactName, email: e.email, phone: e.phone, description: e.description });
  const issues = checks.filter((c) => !c.ok).map((c) => `${c.field}: ${c.message}`);
  const contactable = !!(normEmail(e.email) || normPhone(e.phone));
  // Usable = someone can reply and there is something to reply to. Other gaps are reported but do not block.
  return { valid: contactable && !!e.description?.trim(), contactable, complete: issues.length === 0, issues, checks };
}

export type DuplicateCandidate = { type: "enquiry" | "dynamics_lead"; id: string; label: string; confidence: number; reasons: string[] };

/** Score how likely two records are the same enquiry. An email match alone is never enough to call it a duplicate. */
export function duplicateScore(a: LeadLike, b: { email?: string | null; phone?: string | null; name?: string | null; description?: string | null; at?: Date }, windowHours = 72) {
  const reasons: string[] = [];
  let s = 0;
  const ea = normEmail(a.email), eb = normEmail(b.email), pa = normPhone(a.phone), pb = normPhone(b.phone);
  if (ea && ea === eb) { s += 0.45; reasons.push("same email address"); }
  if (pa && pa === pb) { s += 0.3; reasons.push("same phone number"); }
  if (!reasons.length) return { confidence: 0, reasons };
  const sim = contentSimilarity(a.description, b.description);
  if (sim != null && sim >= 0.6) { s += 0.3; reasons.push(`very similar message (${Math.round(sim * 100)}%)`); }
  else if (sim != null && sim < 0.25) { s -= 0.15; reasons.push("different message: may be a separate, legitimate enquiry"); }
  if (a.contactName && b.name && nameSimilarity(a.contactName, b.name) >= 0.8) { s += 0.1; reasons.push("same name"); }
  if (a.submittedAt && b.at) {
    const h = Math.abs(a.submittedAt.getTime() - b.at.getTime()) / 3600_000;
    if (h <= windowHours) { s += 0.1; reasons.push(`received within ${Math.max(1, Math.round(h))} h of each other`); } else { s -= 0.1; reasons.push("received days apart"); }
  }
  return { confidence: Math.max(0, Math.min(1, Math.round(s * 100) / 100)), reasons };
}

export async function findDuplicates(db: Db, e: LeadLike, opts: { windowDays?: number } = {}) {
  const emailNorm = normEmail(e.email), phoneNorm = normPhone(e.phone), out: DuplicateCandidate[] = [];
  if (emailNorm || phoneNorm) {
    const idMatch = or(emailNorm ? eq(enquiries.emailNorm, emailNorm) : sql`false`, phoneNorm ? eq(enquiries.phoneNorm, phoneNorm) : sql`false`);
    const since = new Date((e.submittedAt ?? new Date()).getTime() - (opts.windowDays ?? 30) * 86400_000);
    const others = await db.select().from(enquiries).where(and(idMatch, gte(enquiries.submittedAt, since), e.id ? ne(enquiries.id, e.id) : sql`true`)).limit(25);
    for (const o of others) {
      const d = duplicateScore(e, { email: o.email, phone: o.phone, name: o.contactName, description: o.description, at: o.submittedAt });
      if (d.confidence > 0) out.push({ type: "enquiry", id: o.id, label: `ENQ-${o.ref}`, ...d });
    }
    const crmMatch = or(emailNorm ? eq(crmRecords.emailNorm, emailNorm) : sql`false`, phoneNorm ? eq(crmRecords.phoneNorm, phoneNorm) : sql`false`);
    for (const r of await db.select().from(crmRecords).where(and(eq(crmRecords.entity, "lead"), crmMatch)).limit(25)) {
      const l = r.data as unknown as CrmLead;
      const d = duplicateScore(e, { email: l.email, phone: l.phone ?? l.mobile, name: l.fullName, description: l.description, at: r.createdOn ?? undefined }, 96);
      if (d.confidence > 0) out.push({ type: "dynamics_lead", id: r.id, label: l.subject ?? l.fullName ?? "Dynamics lead", ...d });
    }
  }
  out.sort((a, b) => b.confidence - a.confidence);
  const top = out[0]?.confidence ?? 0;
  return { isDuplicate: top >= 0.8, possibleDuplicate: top >= 0.55 && top < 0.8, topConfidence: top, candidates: out.slice(0, 8) };
}

const INTENT = /\b(quot(e|ation)|pricing|price|how much|demo|proposal|tender|order|purchase|call ?back|site visit|survey|budget|timescale|lead time)\b/i;

export function scoreLead(e: LeadLike, ctx: { duplicate?: boolean; possibleDuplicate?: boolean; qualifiedAt?: number } = {}) {
  const reasons: string[] = [];
  let score = 0;
  const add = (n: number, why: string) => { score += n; reasons.push(`${n > 0 ? "+" : ""}${n} ${why}`); };
  if (normEmail(e.email)) add(20, "valid email address");
  if (normPhone(e.phone)) add(10, "valid phone number");
  if (e.contactName) add(10, "name supplied");
  if (e.company) add(10, "company supplied");
  if ((e.description ?? "").trim().length >= 40) add(10, "detailed message");
  const cat = e.category as Category;
  if (cat === "new_sales_enquiry") add(25, "classified as a new sales enquiry");
  else if (cat === "existing_customer_enquiry") add(15, "existing customer enquiry");
  if (INTENT.test(e.description ?? "")) add(10, "buying language in the message");
  if (["leadpages", "wordpress_form", "referral_partner", "campaign"].includes(e.originalSource)) add(5, `came from ${e.originalSource.replace("_", " ")}`);
  if (ctx.duplicate) add(-30, "duplicate of an enquiry or lead already held");
  else if (ctx.possibleDuplicate) add(-10, "possible duplicate (needs review)");
  if (NON_SALES_CATEGORIES.includes(cat)) { reasons.push(`capped at 10: classified as ${cat.replace(/_/g, " ")}, not a sales lead`); score = Math.min(score, 10); }
  // Nobody can follow up a lead that cannot be contacted, however good the message is.
  if (!normEmail(e.email) && !normPhone(e.phone)) { reasons.push("capped at 30: no usable email address or phone number"); score = Math.min(score, 30); }
  score = Math.max(0, Math.min(100, score));
  const qualifiedAt = ctx.qualifiedAt ?? 60;
  return { score, qualified: score >= qualifiedAt, qualifiedAt, band: score >= 75 ? "hot" : score >= qualifiedAt ? "qualified" : score >= 35 ? "nurture" : "unqualified", reasons };
}

export function assignLead(e: Pick<Enquiry, "department" | "description" | "formName" | "website">, st: Settings, override: { department?: string; owner?: string } = {}) {
  const text = `${e.formName ?? ""} ${e.website ?? ""} ${e.description ?? ""}`.toLowerCase();
  const hit = st.departments.find((d) => d.keywords.some((k) => text.includes(k.toLowerCase())));
  const department = override.department || e.department || hit?.name || null;
  const owners = department ? st.crm.departmentOwners[department] ?? [] : [];
  const owner = override.owner || owners[0] || null;
  const reason = override.department ? "department set by the workflow step" : e.department ? "department recorded at ingestion" : hit ? `message mentions “${hit.keywords.find((k) => text.includes(k.toLowerCase()))}”` : "no department rule matched";
  return { department, owner, candidateOwners: owners, assigned: !!department, reason };
}

/** The enquiry fields workflows and agents are allowed to see. Deliberately a short list. */
export const enquiryView = (e: Enquiry) => ({
  id: e.id, ref: `ENQ-${e.ref}`, contactName: e.contactName, email: e.email, phone: e.phone, company: e.company, description: e.description, formName: e.formName,
  website: e.website, originalSource: e.originalSource, ingestionChannel: e.ingestionChannel, department: e.department, category: e.category, status: e.status,
  submittedAt: e.submittedAt.toISOString(), dynamicsLeadId: e.dynamicsLeadId, dynamicsContactId: e.dynamicsContactId, score: e.score, assignedOwner: e.assignedOwner, flags: e.flags,
});
