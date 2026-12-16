import { and, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import type { Settings } from "@/domain/settings";
import { ORIGIN_PRIORITY, type Category, type NormalisedEvent, type OriginalSource } from "@/domain/types";
import type { SourceRow } from "@/connectors/types";
import { normEmail, normPhone, validateContact } from "@/lib/normalise";
import { classifyText } from "./classify";
import { scoreEventToEnquiry } from "./scoring";

const { enquiries, sourceEvents, eventRefs, actions } = schema;
export type IngestResult = { retrieved: number; created: number; duplicates: number; attached: number; newEnquiries: number; enquiryIds: string[] };

/** Sources where a person filled in an enquiry form: presumed to be sales unless clearly otherwise. */
const PRESUMED_SALES: OriginalSource[] = ["leadpages", "wordpress_form", "webhook", "referral_partner", "campaign", "csv"];

function categorise(ev: NormalisedEvent): { category: Category; confidence?: number } {
  if (ev.category) return { category: ev.category, confidence: ev.categoryConfidence };
  const c = classifyText({ body: ev.description });
  if (PRESUMED_SALES.includes(ev.originalSource))
    return c.confidence >= 0.75 && c.category !== "new_sales_enquiry" && c.category !== "requires_manual_review" ? { category: c.category, confidence: c.confidence } : { category: "new_sales_enquiry" };
  return { category: c.category, confidence: c.confidence };
}

function department(ev: NormalisedEvent, source: SourceRow, st: Settings): string | undefined {
  const text = `${ev.formName ?? ""} ${ev.productService ?? ""} ${ev.description ?? ""} ${ev.campaign?.utm_campaign ?? ""}`.toLowerCase();
  return st.departments.find((d) => d.keywords.some((k) => k && text.includes(k.toLowerCase())))?.name ?? source.department ?? undefined;
}

/**
 * Steps 1–4 of reconciliation: store the original event exactly once, normalise it, and group it
 * with any enquiry it belongs to. Original events are never altered or discarded by grouping.
 */
export async function ingestEvents(db: Db, source: SourceRow, events: NormalisedEvent[], st: Settings): Promise<IngestResult> {
  const res: IngestResult = { retrieved: events.length, created: 0, duplicates: 0, attached: 0, newEnquiries: 0, enquiryIds: [] };
  const touched = new Set<string>();
  for (const ev of [...events].sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())) {
    if (!ev.sourceRecordId || Number.isNaN(ev.occurredAt.getTime())) continue;
    const emailNorm = normEmail(ev.contact.email), phoneNorm = normPhone(ev.contact.phone);
    await db.transaction(async (tx) => {
      // The unique (source, source record id) index is the idempotency control for duplicate deliveries.
      const [row] = await tx.insert(sourceEvents).values({
        sourceId: source.id, sourceRecordId: ev.sourceRecordId.slice(0, 300), originalSource: ev.originalSource, ingestionChannel: ev.ingestionChannel,
        occurredAt: ev.occurredAt, emailNorm, phoneNorm, link: ev.link, data: { ...ev, occurredAt: ev.occurredAt.toISOString() },
      }).onConflictDoNothing().returning({ id: sourceEvents.id });
      if (!row) { res.duplicates++; return; }
      res.created++;

      // Candidate enquiries: shared identifiers first, then same person inside the time window.
      const refPairs = Object.entries(ev.refs ?? {});
      const byRef = refPairs.length
        ? await tx.select({ enquiryId: eventRefs.enquiryId }).from(eventRefs).where(or(...refPairs.map(([k, v]) => and(eq(eventRefs.key, k), eq(eventRefs.value, v)))))
        : [];
      const win = st.matching.correlationWindowMinutes * 60_000;
      const ident = [emailNorm && eq(enquiries.emailNorm, emailNorm), phoneNorm && eq(enquiries.phoneNorm, phoneNorm)].filter(Boolean) as ReturnType<typeof eq>[];
      const candidates = await tx.select().from(enquiries).where(or(
        byRef.length ? inArray(enquiries.id, byRef.map((r) => r.enquiryId)) : sql`false`,
        ident.length ? and(or(...ident), gte(enquiries.submittedAt, new Date(ev.occurredAt.getTime() - win)), lte(enquiries.submittedAt, new Date(ev.occurredAt.getTime() + win))) : sql`false`,
      ));
      let best: { enq: typeof candidates[number]; score: number; reasons: string[] } | undefined;
      for (const enq of candidates) {
        if (enq.resolution === "merged") continue;
        const refs = await tx.select().from(eventRefs).where(eq(eventRefs.enquiryId, enq.id));
        const sc = scoreEventToEnquiry({ emailNorm, phoneNorm, occurredAt: ev.occurredAt, description: ev.description, formName: ev.formName, refs: ev.refs },
          { ...enq, refs: refs.map((r) => ({ [r.key]: r.value })) }, st.matching);
        if (!best || sc.score > best.score) best = { enq, score: sc.score, reasons: sc.reasons };
      }

      let enquiryId: string;
      if (best && best.score >= st.matching.correlationAutoThreshold) {
        enquiryId = best.enq.id;
        const e = best.enq, prov = { ...e.provenance }, patch: Partial<typeof enquiries.$inferInsert> = {};
        const upgrade = ORIGIN_PRIORITY[ev.originalSource] > ORIGIN_PRIORITY[e.originalSource as OriginalSource];
        const fill = <K extends "contactName" | "email" | "phone" | "company" | "description" | "productService" | "website" | "formName">(k: K, v?: string) => {
          if (v && (!e[k] || (upgrade && (k === "website" || k === "formName")))) { patch[k] = v; prov[k] = row.id; }
        };
        fill("contactName", ev.contact.name); fill("email", ev.contact.email); fill("phone", ev.contact.phone); fill("company", ev.contact.company);
        fill("description", ev.description); fill("productService", ev.productService); fill("website", ev.website); fill("formName", ev.formName);
        if (patch.email) patch.emailNorm = normEmail(patch.email);
        if (patch.phone) patch.phoneNorm = normPhone(patch.phone);
        if (!e.campaign && ev.campaign) patch.campaign = ev.campaign;
        if (!e.consent && ev.consent) patch.consent = ev.consent;
        if (upgrade) { patch.originalSource = ev.originalSource; patch.ingestionChannel = ev.ingestionChannel; }
        if (ev.occurredAt < e.submittedAt) patch.submittedAt = ev.occurredAt;
        if (!e.department) patch.department = department(ev, source, st);
        // A source system's own classification (e.g. a Freshdesk ticket type) refines a presumed category.
        if (e.categoryConfidence == null && ev.category && (ev.categoryConfidence ?? 0) >= 0.7 && ev.category !== "requires_manual_review") { patch.category = ev.category; patch.categoryConfidence = ev.categoryConfidence; }
        await tx.update(enquiries).set({ ...patch, provenance: prov }).where(eq(enquiries.id, e.id));
        await tx.update(sourceEvents).set({ enquiryId, role: "duplicate_notification", correlation: { confidence: best.score, reasons: best.reasons } }).where(eq(sourceEvents.id, row.id));
        res.attached++;
      } else {
        const cat = categorise(ev);
        const fields = ["contactName", "email", "phone", "company", "description", "productService", "website", "formName"];
        const review = best && best.score >= st.matching.correlationReviewThreshold ? best : undefined;
        const [created] = await tx.insert(enquiries).values({
          originalSource: ev.originalSource, ingestionChannel: ev.ingestionChannel, website: ev.website, formName: ev.formName,
          contactName: ev.contact.name, email: ev.contact.email, emailNorm, phone: ev.contact.phone, phoneNorm, company: ev.contact.company,
          description: ev.description, productService: ev.productService, department: department(ev, source, st), submittedAt: ev.occurredAt,
          campaign: ev.campaign, consent: ev.consent, category: cat.category, categoryConfidence: cat.confidence,
          validation: validateContact({ name: ev.contact.name, email: ev.contact.email, phone: ev.contact.phone, description: ev.description }),
          provenance: Object.fromEntries(fields.map((f) => [f, row.id])), inferred: ev.inferred ?? [],
          flags: review ? ["possible_duplicate"] : [],
        }).returning({ id: enquiries.id, ref: enquiries.ref });
        enquiryId = created.id;
        await tx.update(sourceEvents).set({ enquiryId, role: "primary", correlation: review ? { confidence: review.score, reasons: review.reasons, candidateEnquiryId: review.enq.id } : undefined }).where(eq(sourceEvents.id, row.id));
        if (review) {
          // Uncertain match: keep them separate and ask a person. Idempotent per pair.
          await tx.insert(actions).values({
            enquiryId, type: "merge_enquiries", status: "pending", dryRun: false,
            summary: `ENQ-${created.ref} may be the same enquiry as ENQ-${review.enq.ref} (${Math.round(review.score * 100)}% — ${review.reasons.join("; ")})`,
            payload: { intoEnquiryId: review.enq.id, confidence: review.score, reasons: review.reasons }, idempotencyKey: `merge:${review.enq.id}:${enquiryId}`,
          }).onConflictDoNothing();
        }
        res.newEnquiries++;
      }
      if (refPairs.length) await tx.insert(eventRefs).values(refPairs.map(([key, value]) => ({ eventId: row.id, enquiryId, key, value }))).onConflictDoNothing();
      touched.add(enquiryId);
    });
  }
  // The primary event is the one closest to the origin (a form submission outranks its email notification).
  for (const id of touched) await assignRoles(db, id);
  res.enquiryIds = [...touched];
  return res;
}

export async function assignRoles(db: Db, enquiryId: string) {
  const evs = await db.select({ id: sourceEvents.id, o: sourceEvents.originalSource, c: sourceEvents.ingestionChannel, at: sourceEvents.occurredAt }).from(sourceEvents).where(eq(sourceEvents.enquiryId, enquiryId));
  if (!evs.length) return;
  const rank = (e: typeof evs[number]) => ORIGIN_PRIORITY[e.o as OriginalSource] * 10 - (e.c === "graph_mail" ? 5 : 0);
  const primary = [...evs].sort((a, b) => rank(b) - rank(a) || a.at.getTime() - b.at.getTime())[0];
  await db.update(sourceEvents).set({ role: sql`case when ${sourceEvents.id} = ${primary.id} then 'primary' else 'duplicate_notification' end` }).where(eq(sourceEvents.enquiryId, enquiryId));
}
