import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { connectorFor, crmProviderFor } from "@/connectors/registry";
import type { CrmSnapshot, SourceRow, SyncContext } from "@/connectors/types";
import type { CrmEntity, NormalisedEvent } from "@/domain/types";
import { decryptJson } from "@/lib/crypto";
import { env } from "@/lib/env";
import { ConnectorError } from "@/lib/http";
import { normEmail, normName, normPhone } from "@/lib/normalise";
import { audit, getSettings } from "@/lib/store";
import { getAppToken } from "@/lib/tokens";
import { ingestEvents, type IngestResult } from "./ingest";

const { sources, syncRuns, crmRecords, enquiries, incidents } = schema;

/** How long scheduled polling pauses after `failures` consecutive failures: doubles from the base, capped. 0 = circuit closed. */
export function circuitPauseMinutes(failures: number, r: { circuitFailures: number; circuitBaseMinutes: number; circuitMaxMinutes: number }): number {
  if (failures < r.circuitFailures) return 0;
  return Math.min(r.circuitMaxMinutes, r.circuitBaseMinutes * 2 ** Math.min(20, failures - r.circuitFailures));
}

/** One incident per outage of a source: opened at the first failure, added to on each later one, closed at the next success. */
async function recordIncident(db: Db, source: SourceRow, now: Date, ev: { event: string; detail?: string }, mode: "fail" | "note" | "close" = "fail") {
  const closing = mode === "close";
  const [open] = await db.select().from(incidents).where(and(eq(incidents.sourceId, source.id), isNull(incidents.endedAt)));
  const entry = { at: now.toISOString(), event: ev.event, ...(ev.detail ? { detail: ev.detail.slice(0, 300) } : {}) };
  if (!open) { if (!closing) await db.insert(incidents).values({ sourceId: source.id, sourceName: source.name, startedAt: now, failures: 1, timeline: [entry] }); return; }
  // Long outages keep the first entries and the most recent ones.
  const tl = [...open.timeline, entry], timeline = tl.length > 60 ? [...tl.slice(0, 10), ...tl.slice(-50)] : tl;
  await db.update(incidents).set({ timeline, failures: open.failures + (mode === "fail" ? 1 : 0), ...(closing ? { endedAt: now } : {}) }).where(eq(incidents.id, open.id));
}
export type SyncOutcome = { ok: boolean; sourceId: string; retrieved: number; created: number; duplicates: number; error?: string; errorKind?: string; enquiryIds: string[] };

export async function buildContext(db: Db, source: SourceRow, now: Date, range?: { from: Date; to: Date }): Promise<SyncContext> {
  return { source, secrets: decryptJson(source.secretsEnc), settings: await getSettings(db), now, range, getToken: getAppToken };
}

export async function upsertCrm(db: Db, snap: Pick<CrmSnapshot, "leads" | "contacts" | "accounts" | "tasks" | "owners">, now: Date) {
  const rows: (typeof crmRecords.$inferInsert)[] = [
    ...snap.leads.map((l) => ({ entity: "lead" as CrmEntity, id: l.id, data: l, emailNorm: normEmail(l.email), phoneNorm: normPhone(l.phone) ?? normPhone(l.mobile), nameNorm: normName(l.fullName), sourceRef: l.sourceRef, createdOn: new Date(l.createdOn) })),
    ...snap.contacts.map((c) => ({ entity: "contact" as CrmEntity, id: c.id, data: c, emailNorm: normEmail(c.email), phoneNorm: normPhone(c.phone), nameNorm: normName(c.fullName) })),
    ...snap.accounts.map((a) => ({ entity: "account" as CrmEntity, id: a.id, data: a, emailNorm: normEmail(a.email), phoneNorm: normPhone(a.phone), nameNorm: normName(a.name) })),
    ...snap.tasks.map((t) => ({ entity: "task" as CrmEntity, id: t.id, data: t, regardingId: t.regardingId, createdOn: new Date(t.createdOn) })),
    ...snap.owners.map((o) => ({ entity: "owner" as CrmEntity, id: o.id, data: o, nameNorm: normName(o.name) })),
  ].map((r) => ({ ...r, data: r.data as unknown as Record<string, unknown>, seenAt: now }));
  for (let i = 0; i < rows.length; i += 200) {
    await db.insert(crmRecords).values(rows.slice(i, i + 200)).onConflictDoUpdate({
      target: [crmRecords.entity, crmRecords.id],
      set: { data: sql`excluded.data`, emailNorm: sql`excluded.email_norm`, phoneNorm: sql`excluded.phone_norm`, nameNorm: sql`excluded.name_norm`, sourceRef: sql`excluded.source_ref`, regardingId: sql`excluded.regarding_id`, createdOn: sql`excluded.created_on`, seenAt: now },
    });
  }
  return rows.length;
}

/**
 * Run one source. Every attempt is recorded, success or failure. A failure marks the source
 * failed/degraded and leaves the checkpoint untouched — it is never recorded as "0 records".
 */
export async function syncSource(db: Db, sourceId: string, opts: { trigger?: string; range?: { from: Date; to: Date }; now?: Date; actor?: string } = {}): Promise<SyncOutcome> {
  const now = opts.now ?? new Date();
  const [source] = await db.select().from(sources).where(eq(sources.id, sourceId));
  if (!source) throw new Error("Unknown source");
  const out: SyncOutcome = { ok: false, sourceId, retrieved: 0, created: 0, duplicates: 0, enquiryIds: [] };
  if (!source.enabled) return { ...out, error: "source is disabled" };
  const started = Date.now();
  const [run] = await db.insert(syncRuns).values({ sourceId, startedAt: now, status: "running", trigger: opts.trigger ?? "schedule" }).returning({ id: syncRuns.id });
  try {
    if (source.mode === "mock" && env.isProd) throw new ConnectorError("config", "This source uses mock data, which is not permitted in production. Switch it to live or disable it.");
    const ctx = await buildContext(db, source, now, opts.range);
    let checkpoint: Record<string, unknown> | undefined, ingest: IngestResult | undefined, retrieved = 0, lastRecordAt: Date | undefined;
    if (source.kind === "dataverse") {
      const emails = await db.selectDistinct({ e: enquiries.emailNorm }).from(enquiries).where(isNotNull(enquiries.emailNorm));
      const snap = await crmProviderFor(source).fetchSnapshot({ ...ctx, lookupEmails: emails.map((r) => r.e!) });
      retrieved = await upsertCrm(db, snap, now);
      checkpoint = snap.checkpoint;
    } else {
      const connector = connectorFor(source);
      if (!connector?.sync) { // push-only sources (webhooks, CSV) have nothing to poll
        await db.update(syncRuns).set({ finishedAt: new Date(), status: "success" }).where(eq(syncRuns.id, run.id));
        return { ...out, ok: true };
      }
      const r = await connector.sync(ctx);
      retrieved = r.events.length; checkpoint = r.checkpoint;
      ingest = await ingestEvents(db, source, r.events, ctx.settings);
      lastRecordAt = r.events.reduce<Date | undefined>((mx, e: NormalisedEvent) => (!mx || e.occurredAt > mx ? e.occurredAt : mx), undefined);
    }
    // Checkpoint advances only after the records are safely stored.
    await db.update(sources).set({
      status: "healthy", authStatus: "ok", lastAttemptAt: now, lastSuccessAt: now, lastError: null, consecutiveFailures: 0, throttledUntil: null, circuitOpenUntil: null,
      ...(checkpoint ? { checkpoint } : {}), ...(lastRecordAt ? { lastRecordAt } : {}), lastLatencyMs: Date.now() - started,
      recordsRetrieved: sql`${sources.recordsRetrieved} + ${retrieved}`, recordsProcessed: sql`${sources.recordsProcessed} + ${ingest?.created ?? retrieved}`,
    }).where(eq(sources.id, sourceId));
    await db.update(syncRuns).set({ finishedAt: new Date(), status: "success", retrieved, created: ingest?.created ?? retrieved, duplicates: ingest?.duplicates ?? 0 }).where(eq(syncRuns.id, run.id));
    if (source.status === "failed") await audit(db, "system:sync", "source.recovered", { type: "source", id: sourceId }, { name: source.name });
    if (source.consecutiveFailures > 0) await recordIncident(db, source, now, { event: "Recovered", detail: `After ${source.consecutiveFailures} failed attempt(s).` }, "close");
    return { ok: true, sourceId, retrieved, created: ingest?.created ?? retrieved, duplicates: ingest?.duplicates ?? 0, enquiryIds: ingest?.enquiryIds ?? [] };
  } catch (e) {
    const ce = e instanceof ConnectorError ? e : new ConnectorError("unavailable", (e as Error).message);
    const failures = source.consecutiveFailures + 1, throttled = ce.kind === "throttled";
    const pause = throttled ? 0 : circuitPauseMinutes(failures, (await getSettings(db)).reliability);
    const openUntil = pause ? new Date(now.getTime() + pause * 60000) : null;
    await db.update(sources).set({
      status: throttled ? "degraded" : ce.kind === "auth" || ce.kind === "config" || failures >= 2 ? "failed" : "degraded",
      authStatus: ce.kind === "auth" ? "failed" : source.authStatus, lastAttemptAt: now, lastError: ce.message.slice(0, 500), consecutiveFailures: failures,
      lastLatencyMs: Date.now() - started, circuitOpenUntil: openUntil,
      ...(throttled ? { throttledUntil: new Date(now.getTime() + (ce.retryAfterSec ?? 60) * 1000), throttleCount: source.throttleCount + 1 } : {}),
    }).where(eq(sources.id, sourceId));
    await db.update(syncRuns).set({ finishedAt: new Date(), status: throttled ? "throttled" : "failed", error: ce.message.slice(0, 500) }).where(eq(syncRuns.id, run.id));
    if (source.status !== "failed" && !throttled) await audit(db, "system:sync", "source.failed", { type: "source", id: sourceId }, { name: source.name, kind: ce.kind, error: ce.message.slice(0, 300) });
    await recordIncident(db, source, now, { event: throttled ? "Rate limited" : failures === 1 ? "First failure" : "Failed again", detail: `${ce.kind}: ${ce.message}` });
    if (openUntil) await recordIncident(db, source, now, { event: "Scheduled polling paused", detail: `${failures} failures in a row. Next automatic attempt after ${pause} minute(s); “Sync now” still tries immediately.` }, "note");
    return { ...out, error: ce.message, errorKind: ce.kind };
  }
}

/** Sources that are enabled, have polled before, and have gone quiet for much longer than they normally do. */
export async function staleSources(db: Db, now: Date) {
  const rows = await db.select().from(sources).where(and(eq(sources.enabled, true)));
  return rows.filter((s) => s.kind !== "csv").map((s) => {
    const overdueMin = s.lastSuccessAt ? (now.getTime() - s.lastSuccessAt.getTime()) / 60000 : Infinity;
    const notSyncing = s.status === "failed" || (connectorFor(s)?.sync !== undefined || s.kind === "dataverse") && overdueMin > Math.max(3 * s.pollMinutes, 60);
    return { source: s, notSyncing, overdueMin };
  });
}
