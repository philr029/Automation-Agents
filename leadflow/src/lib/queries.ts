import { and, desc, eq, gte, ilike, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { EXCEPTION_STATUSES, type CrmLead } from "@/domain/types";
import { getSettings } from "./store";

const { enquiries, sourceEvents, sources, actions, crmRecords } = schema;
export type Filters = { from?: Date; to?: Date; source?: string; department?: string; status?: string[]; q?: string; flag?: string; page?: number; unresolved?: boolean };
type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

/** Parse and bound URL filters. Unknown values are ignored rather than trusted. */
export function parseFilters(sp: SP, defaults: { days?: number } = {}): Filters & { days: number } {
  const days = Math.min(365, Math.max(1, Number(one(sp.days)) || defaults.days || 30));
  const d = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : undefined);
  const from = d(one(sp.from)), toDay = d(one(sp.to));
  const status = (Array.isArray(sp.status) ? sp.status : one(sp.status)?.split(",") ?? []).filter((s) => /^[a-z_]+$/.test(s));
  return {
    days, from: from ?? (one(sp.all) ? undefined : new Date(Date.now() - days * 86400_000)), to: toDay ? new Date(toDay.getTime() + 86400_000) : undefined,
    source: one(sp.source)?.slice(0, 40), department: one(sp.department)?.slice(0, 80), status: status.length ? status : undefined,
    q: one(sp.q)?.slice(0, 100), flag: one(sp.flag)?.slice(0, 40), page: Math.max(1, Number(one(sp.page)) || 1),
  };
}

function where(f: Filters): SQL | undefined {
  const c: (SQL | undefined)[] = [sql`${enquiries.resolution} is distinct from 'merged'`];
  if (f.from) c.push(gte(enquiries.submittedAt, f.from));
  if (f.to) c.push(lte(enquiries.submittedAt, f.to));
  if (f.source) c.push(eq(enquiries.originalSource, f.source));
  if (f.department) c.push(eq(enquiries.department, f.department));
  if (f.status) c.push(inArray(enquiries.status, f.status));
  if (f.unresolved) c.push(isNull(enquiries.resolvedAt));
  if (f.flag) c.push(sql`${enquiries.flags} @> ${JSON.stringify([f.flag])}::jsonb`);
  if (f.q) {
    const like = `%${f.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%`, ref = f.q.match(/^(?:ENQ-)?(\d+)$/i)?.[1];
    c.push(or(ilike(enquiries.contactName, like), ilike(enquiries.email, like), ilike(enquiries.company, like), ilike(enquiries.phone, like), ilike(enquiries.description, like), ref ? eq(enquiries.ref, Number(ref)) : undefined));
  }
  return and(...c);
}

export const PAGE_SIZE = 50;
export async function listEnquiries(db: Db, f: Filters, limit = PAGE_SIZE) {
  const w = where(f);
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(enquiries).where(w);
  const rows = await db.select().from(enquiries).where(w).orderBy(desc(enquiries.submittedAt)).limit(limit).offset(((f.page ?? 1) - 1) * limit);
  const counts = rows.length ? await db.select({ id: sourceEvents.enquiryId, n: sql<number>`count(*)::int` }).from(sourceEvents).where(inArray(sourceEvents.enquiryId, rows.map((r) => r.id))).groupBy(sourceEvents.enquiryId) : [];
  const m = new Map(counts.map((c) => [c.id, c.n]));
  return { total: n, rows: rows.map((r) => ({ ...r, eventCount: m.get(r.id) ?? 0 })) };
}

export async function dashboard(db: Db, f: Filters) {
  const w = where(f), st = await getSettings(db);
  const rows = await db.select({ id: enquiries.id, status: enquiries.status, source: enquiries.originalSource, department: enquiries.department, submittedAt: enquiries.submittedAt, flags: enquiries.flags, validation: enquiries.validation, leadId: enquiries.dynamicsLeadId, resolvedAt: enquiries.resolvedAt }).from(enquiries).where(w);
  const ids = rows.map((r) => r.id);
  const evs = ids.length ? await db.select({ sourceId: sourceEvents.sourceId, n: sql<number>`count(*)::int`, dup: sql<number>`count(*) filter (where ${sourceEvents.role} = 'duplicate_notification')::int` }).from(sourceEvents).where(inArray(sourceEvents.enquiryId, ids)).groupBy(sourceEvents.sourceId) : [];
  const srcs = await db.select().from(sources).orderBy(sources.name);
  const byStatus: Record<string, number> = {}, bySource: Record<string, number> = {};
  for (const r of rows) { byStatus[r.status] = (byStatus[r.status] ?? 0) + 1; bySource[r.source] = (bySource[r.source] ?? 0) + 1; }
  const [{ n: pendingApprovals }] = await db.select({ n: sql<number>`count(*)::int` }).from(actions).where(eq(actions.status, "pending"));
  const [{ n: failedActions }] = await db.select({ n: sql<number>`count(*)::int` }).from(actions).where(eq(actions.status, "failed"));
  // CRM processing time: how long Dynamics took to hold a lead after the customer submitted.
  const leadIds = rows.map((r) => r.leadId).filter(Boolean) as string[];
  const leads = leadIds.length ? await db.select({ id: crmRecords.id, data: crmRecords.data }).from(crmRecords).where(and(eq(crmRecords.entity, "lead"), inArray(crmRecords.id, leadIds))) : [];
  const created = new Map(leads.map((l) => [l.id, new Date((l.data as unknown as CrmLead).createdOn).getTime()]));
  const lags = rows.filter((r) => r.leadId && created.has(r.leadId)).map((r) => (created.get(r.leadId!)! - r.submittedAt.getTime()) / 60000).filter((x) => x >= 0);
  const departments = [...new Set((await db.selectDistinct({ d: enquiries.department }).from(enquiries)).map((r) => r.d).filter(Boolean))] as string[];
  const failing = srcs.filter((s) => s.enabled && s.status === "failed");
  return {
    unique: rows.length, events: evs.reduce((s, e) => s + e.n, 0), duplicates: evs.reduce((s, e) => s + e.dup, 0),
    byStatus, bySource: Object.entries(bySource).sort((a, b) => b[1] - a[1]),
    byConnection: srcs.filter((s) => s.kind !== "dataverse").map((s) => ({ source: s, events: evs.find((e) => e.sourceId === s.id)?.n ?? 0 })),
    invalidContact: rows.filter((r) => r.validation.some((v) => (v.field === "email" || v.field === "phone" || v.field === "contactable") && !v.ok && !/^No (email|telephone)/.test(v.message))).length,
    exceptions: rows.filter((r) => (EXCEPTION_STATUSES as string[]).includes(r.status) && !r.resolvedAt).length,
    pendingApprovals, failedActions, sources: srcs, failing, departments,
    avgProcessingMin: lags.length ? lags.reduce((a, b) => a + b, 0) / lags.length : null, lagSample: lags.length,
    minutesSaved: rows.length * st.metrics.minutesSavedPerEnquiry, minutesPerEnquiry: st.metrics.minutesSavedPerEnquiry,
  };
}

export async function enquiryDetail(db: Db, id: string) {
  const [e] = await db.select().from(enquiries).where(eq(enquiries.id, id));
  if (!e) return null;
  const events = await db.select({ ev: sourceEvents, sourceName: sources.name }).from(sourceEvents).leftJoin(sources, eq(sources.id, sourceEvents.sourceId)).where(eq(sourceEvents.enquiryId, id)).orderBy(sourceEvents.occurredAt);
  const crmIds = [e.dynamicsLeadId, e.dynamicsContactId, e.dynamicsAccountId, ...e.dynamicsTaskIds, ...e.evidence.map((x) => x.ref)].filter(Boolean) as string[];
  const crm = crmIds.length ? await db.select().from(crmRecords).where(inArray(crmRecords.id, crmIds)) : [];
  const owners = await db.select().from(crmRecords).where(eq(crmRecords.entity, "owner"));
  const acts = await db.select().from(actions).where(eq(actions.enquiryId, id)).orderBy(desc(actions.createdAt));
  const history = await db.select().from(schema.auditLog).where(or(and(eq(schema.auditLog.entityType, "enquiry"), eq(schema.auditLog.entityId, id)), acts.length ? and(eq(schema.auditLog.entityType, "action"), inArray(schema.auditLog.entityId, acts.map((a) => a.id))) : undefined)).orderBy(desc(schema.auditLog.seq)).limit(100);
  return { e, events, crm, owners: new Map(owners.map((o) => [o.id, (o.data as { name: string }).name])), actions: acts, history };
}
