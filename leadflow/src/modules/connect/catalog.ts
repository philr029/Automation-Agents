/**
 * Catalogue sync and publication.
 *
 *   Dynamics ──read (mapped columns only)──▶ catalog_records ──eligibility──▶ proposal ──a person approves──▶ published_items ──▶ websites
 *
 * Rules that must not be weakened:
 *  - A failed read is recorded as a failure. Existing records are kept; nothing is marked as gone.
 *  - Nothing reaches a website without an approved publication. Approval can be rolled back.
 *  - A course is eligible only when its "approved for the website" column is mapped and set.
 *  - A price is eligible only when an audience column is mapped and its value is the public one.
 *    With no audience mapping, no price is eligible: customer-specific prices cannot leak by default.
 */
import { createHash } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { dataverseRecordProvider, type RecordProvider, type RecordRow } from "@/connectors/dataverseRecords";
import { buildContext } from "@/engine/sync";
import { audit } from "@/lib/store";
import { mockRecordProvider } from "@/mock/dataverseRecords";
import type { PublicationChange } from "@/db/schema";

const { sources, dataverseTables, entityMappings, catalogRecords, catalogSyncs, publishedItems, publications } = schema;
export type Fields = Record<string, string | number | boolean | null>;
export const SYNCED_ENTITIES = ["course", "price", "session"] as const;
export const PUBLIC_AUDIENCE = "public";
export const recordProviderFor = (source: { mode: string }): RecordProvider => (source.mode === "mock" ? mockRecordProvider : dataverseRecordProvider);

const truthy = (v: unknown) => v === true || v === 1 || (typeof v === "string" && /^(yes|true|1|approved)$/i.test(v.trim()));
const text = (v: unknown, max = 4000) => (v === null || v === undefined || v === "" ? null : String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, max));
/** Canonical JSON: object keys sorted, so a value read back from a jsonb column hashes the same as the one written. */
const canonical = (d: unknown): unknown =>
  Array.isArray(d) ? d.map(canonical)
  : d && typeof d === "object" && !(d instanceof Date)
    ? Object.fromEntries(Object.keys(d as Record<string, unknown>).sort().map((k) => [k, canonical((d as Record<string, unknown>)[k])]))
    : d;
const hashOf = (d: unknown) => createHash("sha256").update(JSON.stringify(canonical(d))).digest("hex").slice(0, 32);

/** Mapped field key → value. Choices, yes/no and status use the label; lookups keep the id. */
function normalise(row: RecordRow, columns: Record<string, string>, types: Map<string, string>): Fields {
  const out: Fields = {};
  for (const [field, col] of Object.entries(columns)) {
    const cell = row[col]; if (!cell) { out[field] = null; continue; }
    const t = types.get(col) ?? "";
    out[field] = ["Picklist", "State", "Status", "Boolean"].includes(t) ? (cell.label ?? cell.value) : cell.value;
    if (["Lookup", "Customer", "Owner"].includes(t) && cell.label) out[`${field}Name`] = cell.label;
    if (t === "Boolean") out[field] = cell.value === null ? null : truthy(cell.value) || truthy(cell.label);
  }
  return out;
}

/** Read every mapped catalogue entity for one environment. Each entity succeeds or fails on its own. */
export async function syncCatalog(db: Db, sourceId: string, actor: string, now = new Date()) {
  const [s] = await db.select().from(sources).where(eq(sources.id, sourceId));
  if (!s || s.kind !== "dataverse") throw new Error("Not a Dynamics 365 environment");
  const maps = (await db.select().from(entityMappings).where(eq(entityMappings.sourceId, sourceId))).filter((m) => (SYNCED_ENTITIES as readonly string[]).includes(m.entity));
  const results: { entity: string; ok: boolean; read: number; changed: number; error?: string }[] = [];
  for (const m of maps) {
    let r: { entity: string; ok: boolean; read: number; changed: number; error?: string };
    try {
      const [t] = await db.select().from(dataverseTables).where(and(eq(dataverseTables.sourceId, sourceId), eq(dataverseTables.logicalName, m.tableName)));
      if (!t?.detail) throw new Error(`Table ${m.tableName} has not been read. Open Dynamics 365 and read its columns.`);
      const wanted = [...new Set(Object.values(m.columns).filter(Boolean))];
      const cols = t.detail.columns.filter((c) => wanted.includes(c.name));
      const missing = wanted.filter((w) => !cols.some((c) => c.name === w));
      if (missing.length) throw new Error(`Mapped column ${missing[0]} no longer exists in ${m.tableName}.`);
      const rows = await recordProviderFor(s).list(await buildContext(db, s, now), { logicalName: t.logicalName, entitySetName: t.entitySetName ?? undefined, custom: t.custom, displayName: t.displayName ?? undefined }, cols);
      const types = new Map(cols.map((c) => [c.name, c.type]));
      const existing = new Map((await db.select().from(catalogRecords).where(and(eq(catalogRecords.sourceId, sourceId), eq(catalogRecords.entity, m.entity)))).map((x) => [x.externalId, x]));
      let changed = 0; const seen = new Set<string>();
      for (const row of rows) {
        const data = normalise(row, m.columns, types), externalId = text(data.id, 80);
        if (!externalId || seen.has(externalId)) continue;
        seen.add(externalId);
        const hash = hashOf(data), had = existing.get(externalId);
        if (!had) { await db.insert(catalogRecords).values({ sourceId, entity: m.entity, externalId, data, hash, syncedAt: now }); changed++; }
        else { if (had.hash !== hash || had.gone) changed++; await db.update(catalogRecords).set({ data, hash, gone: false, syncedAt: now }).where(and(eq(catalogRecords.sourceId, sourceId), eq(catalogRecords.entity, m.entity), eq(catalogRecords.externalId, externalId))); }
      }
      // Only a successful, complete read may conclude that a record has gone.
      for (const [idv, had] of existing) if (!seen.has(idv) && !had.gone) { await db.update(catalogRecords).set({ gone: true }).where(and(eq(catalogRecords.sourceId, sourceId), eq(catalogRecords.entity, m.entity), eq(catalogRecords.externalId, idv))); changed++; }
      r = { entity: m.entity, ok: true, read: rows.length, changed };
    } catch (e) { r = { entity: m.entity, ok: false, read: 0, changed: 0, error: (e as Error).message.slice(0, 300) }; }
    await db.insert(catalogSyncs).values({ sourceId, entity: r.entity, at: now, ok: r.ok, read: r.read, changed: r.changed, error: r.error ?? null });
    results.push(r);
  }
  await audit(db, actor, "catalog.synced", { type: "source", id: sourceId }, { results });
  const proposals = [];
  for (const kind of ["course", "price"] as const) if (results.find((x) => x.entity === kind)?.ok) proposals.push(await proposePublication(db, kind, now));
  return { results, proposals: proposals.filter(Boolean).length, mapped: maps.length };
}

export const lastSync = async (db: Db, entity: string) => (await db.select().from(catalogSyncs).where(eq(catalogSyncs.entity, entity)).orderBy(desc(catalogSyncs.id)).limit(1))[0];
export const lastGoodSync = async (db: Db, entity: string) => (await db.select().from(catalogSyncs).where(and(eq(catalogSyncs.entity, entity), eq(catalogSyncs.ok, true))).orderBy(desc(catalogSyncs.id)).limit(1))[0];

const staged = async (db: Db, entity: string) => (await db.select().from(catalogRecords).where(eq(catalogRecords.entity, entity))).filter((r) => !r.gone);
const mappingFor = async (db: Db, entity: string) => (await db.select().from(entityMappings).where(eq(entityMappings.entity, entity)))[0];

export type Eligibility = { eligible: Map<string, Fields>; excluded: { externalId: string; name: string; reason: string }[]; blocked?: string };

/** Which staged records may be offered for publication, and why the others may not. */
export async function eligibility(db: Db, kind: "course" | "price", now = new Date()): Promise<Eligibility> {
  const map = await mappingFor(db, kind), rows = await staged(db, kind), eligible = new Map<string, Fields>(), excluded: Eligibility["excluded"] = [];
  if (!map) return { eligible, excluded, blocked: `${kind === "course" ? "Course" : "Price"} is not mapped yet.` };
  if (kind === "course") {
    if (!map.columns.approvedForWeb) return { eligible, excluded, blocked: "Map the “Approved for the website” column for Course. Until then no course can be published." };
    for (const r of rows) {
      const d = r.data, name = String(d.title ?? r.externalId);
      const why = !truthy(d.approvedForWeb) ? "Not approved for the website" : !text(d.title) ? "No title" : d.status && /inactive|retired|draft|cancel/i.test(String(d.status)) ? `Status is ${d.status}` : null;
      if (why) { excluded.push({ externalId: r.externalId, name, reason: why }); continue; }
      eligible.set(r.externalId, { id: r.externalId, code: text(d.code, 60), title: text(d.title, 200), summary: text(d.description), outcomes: text(d.outcomes), qualification: text(d.qualification, 200), accreditation: text(d.accreditation, 200),
        duration: text(d.duration, 60), entry_requirements: text(d.entryRequirements), delivery: text(d.deliveryMethod, 80), category: text(d.categoryName ?? d.category, 120) });
    }
    return { eligible, excluded };
  }
  if (!map.columns.audience) return { eligible, excluded, blocked: "Map the Audience column for Price. Without it Connect cannot tell public prices from customer-specific ones, so no price is published." };
  const courses = (await eligibility(db, "course", now)).eligible;
  for (const r of rows) {
    const d = r.data, name = `${d.courseName ?? courses.get(String(d.course))?.title ?? `course ${String(d.course ?? "?").slice(0, 8)}`} — ${d.amount ?? "?"}`, amount = typeof d.amount === "number" ? d.amount : Number(d.amount);
    const why = String(d.audience ?? "").trim().toLowerCase() !== PUBLIC_AUDIENCE ? `Audience is “${d.audience ?? "not set"}”, not Public`
      : map.columns.approvedForWeb && !truthy(d.approvedForWeb) ? "Not approved for the website"
      : !Number.isFinite(amount) || amount < 0 ? "No valid amount"
      : !courses.has(String(d.course)) ? "Its course is not eligible for the website"
      : d.validFrom && new Date(String(d.validFrom)) > now ? "Not yet effective" : d.validTo && new Date(String(d.validTo)) < now ? "Expired" : null;
    if (why) { excluded.push({ externalId: r.externalId, name, reason: why }); continue; }
    eligible.set(r.externalId, { id: r.externalId, course_id: String(d.course), amount: Math.round(amount * 100) / 100, currency: currencyCode(d.currencyName ?? d.currency), includes_vat: d.vatInclusive === null || d.vatInclusive === undefined ? null : truthy(d.vatInclusive), label: text(d.priceListName ?? d.priceList, 120) });
  }
  return { eligible, excluded };
}
/** Only a recognisable ISO code or a known currency name is passed on; otherwise null, never a guess. */
function currencyCode(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (/^[A-Z]{3}$/.test(s)) return s;
  return /pound sterling|^gbp/i.test(s) ? "GBP" : /^euro$/i.test(s) ? "EUR" : /us dollar/i.test(s) ? "USD" : null;
}

export const published = async (db: Db, kind: "course" | "price") => db.select().from(publishedItems).where(eq(publishedItems.kind, kind));

/** Compare what is eligible with what is published and keep exactly one pending proposal per kind. */
export async function proposePublication(db: Db, kind: "course" | "price", now = new Date()) {
  const { eligible } = await eligibility(db, kind, now), live = new Map((await published(db, kind)).map((p) => [p.externalId, p.data]));
  const changes: PublicationChange[] = [];
  for (const [idv, after] of eligible) { const before = live.get(idv) ?? null; if (!before) changes.push({ externalId: idv, type: "add", before: null, after }); else if (hashOf(before) !== hashOf(after)) changes.push({ externalId: idv, type: "update", before, after }); }
  for (const [idv, before] of live) if (!eligible.has(idv)) changes.push({ externalId: idv, type: "remove", before, after: null });
  changes.sort((a, b) => a.externalId.localeCompare(b.externalId));
  const [pending] = await db.select().from(publications).where(and(eq(publications.kind, kind), eq(publications.status, "pending")));
  if (pending && hashOf(pending.changes) === hashOf(changes)) return pending;
  if (pending) await db.update(publications).set({ status: "superseded", decidedAt: now, decidedBy: "system", note: "Replaced by a newer proposal" }).where(eq(publications.id, pending.id));
  if (!changes.length) return null;
  const [row] = await db.insert(publications).values({ kind, changes, createdAt: now }).returning();
  await audit(db, "system", "publication.proposed", { type: "publication", id: row.id }, { kind, add: changes.filter((c) => c.type === "add").length, update: changes.filter((c) => c.type === "update").length, remove: changes.filter((c) => c.type === "remove").length });
  return row;
}

async function apply(db: Db, kind: string, changes: PublicationChange[], direction: "forward" | "back", now: Date) {
  for (const c of changes) {
    const value = direction === "forward" ? c.after : c.before, key = and(eq(publishedItems.kind, kind), eq(publishedItems.externalId, c.externalId));
    if (!value) await db.delete(publishedItems).where(key);
    else await db.insert(publishedItems).values({ kind, externalId: c.externalId, data: value, publishedAt: now }).onConflictDoUpdate({ target: [publishedItems.kind, publishedItems.externalId], set: { data: value, publishedAt: now } });
  }
}

/** A person approves the proposal they were shown. It is re-checked first: if the data moved on, they must look again. */
export async function decidePublication(db: Db, id: string, decision: "approve" | "reject", actor: string, note = "", now = new Date()) {
  const [p] = await db.select().from(publications).where(eq(publications.id, id));
  if (!p || p.status !== "pending") throw new Error("That proposal is no longer waiting for a decision.");
  if (decision === "reject") { await db.update(publications).set({ status: "rejected", decidedAt: now, decidedBy: actor, note: note.slice(0, 300) || null }).where(eq(publications.id, id)); await audit(db, actor, "publication.rejected", { type: "publication", id }, { kind: p.kind }); return { status: "rejected" as const }; }
  const current = await proposePublication(db, p.kind as "course" | "price", now);
  if (!current || current.id !== id) throw new Error("The data changed after this preview was made. Review the new proposal.");
  if (p.kind === "price") {
    // Belt and braces: re-derive eligibility and refuse anything that is not public right now.
    const ok = (await eligibility(db, "price", now)).eligible;
    if (p.changes.some((c) => c.after && !ok.has(c.externalId))) throw new Error("A price in this proposal is no longer public. Run the sync and review again.");
  }
  await apply(db, p.kind, p.changes, "forward", now);
  await db.update(publications).set({ status: "approved", decidedAt: now, decidedBy: actor, note: note.slice(0, 300) || null }).where(eq(publications.id, id));
  await audit(db, actor, "publication.approved", { type: "publication", id }, { kind: p.kind, version: p.version, changes: p.changes.length });
  if (p.kind === "course") await proposePublication(db, "price", now); // prices of newly published courses become eligible
  return { status: "approved" as const, version: p.version };
}

/** Undo the most recent approved publication of a kind. Older ones cannot be undone out of order. */
export async function rollbackPublication(db: Db, id: string, actor: string, reason: string, now = new Date()) {
  const [p] = await db.select().from(publications).where(eq(publications.id, id));
  const [latest] = p ? await db.select().from(publications).where(and(eq(publications.kind, p.kind), eq(publications.status, "approved"))).orderBy(desc(publications.version)).limit(1) : [];
  if (!p || p.status !== "approved" || latest?.id !== p.id) throw new Error("Only the most recent approved publication can be rolled back.");
  if (reason.trim().length < 5) throw new Error("Give a short reason for the rollback.");
  await apply(db, p.kind, p.changes, "back", now);
  await db.update(publications).set({ status: "rolled_back", note: `Rolled back by ${actor}: ${reason.trim().slice(0, 240)}` }).where(eq(publications.id, id));
  await audit(db, actor, "publication.rolled_back", { type: "publication", id }, { kind: p.kind, version: p.version, reason: reason.trim().slice(0, 240) });
  await proposePublication(db, p.kind as "course" | "price", now); // the undone changes are offered again rather than silently lost
  return { version: p.version };
}

export async function publishedVersion(db: Db, kind: "course" | "price") {
  const [p] = await db.select().from(publications).where(and(eq(publications.kind, kind), eq(publications.status, "approved"))).orderBy(desc(publications.version)).limit(1);
  return { version: p?.version ?? 0, publishedAt: p?.decidedAt ?? null };
}

export type PublicSession = { id: string; course_id: string; starts_at: string; ends_at: string | null; location: string | null; delivery: string | null; places_left: number | null; status: string | null };
/** Upcoming dates for published courses. Operational data: not approval-gated, but always dated. */
export async function publicSessions(db: Db, now = new Date(), staleAfterMin = 180) {
  const courses = new Set((await published(db, "course")).map((c) => c.externalId)), good = await lastGoodSync(db, "session"), last = await lastSync(db, "session");
  const items: PublicSession[] = [];
  for (const r of await staged(db, "session")) {
    const d = r.data, starts = d.startsAt ? new Date(String(d.startsAt)) : null;
    if (!starts || Number.isNaN(starts.getTime()) || starts <= now || !courses.has(String(d.course))) continue;
    const cap = typeof d.capacity === "number" ? d.capacity : null, booked = typeof d.booked === "number" ? d.booked : 0;
    items.push({ id: r.externalId, course_id: String(d.course), starts_at: starts.toISOString(), ends_at: d.endsAt ? new Date(String(d.endsAt)).toISOString() : null, location: text(d.locationName ?? d.location, 160), delivery: text(d.deliveryMethod, 80),
      places_left: /cancel/i.test(String(d.status ?? "")) ? 0 : cap === null ? null : Math.max(0, cap - booked), status: text(d.status, 60) });
  }
  items.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const stale = !good || !last?.ok || now.getTime() - good.at.getTime() > staleAfterMin * 60_000;
  return { items, synced_at: good ? Math.floor(good.at.getTime() / 1000) : null, stale };
}
