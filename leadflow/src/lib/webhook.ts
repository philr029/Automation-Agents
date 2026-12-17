import { eq } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { liveConnector } from "@/connectors/registry";
import { ingestEvents } from "@/engine/ingest";
import { buildContext } from "@/engine/sync";
import { enqueue } from "@/jobs/runner";
import { audit } from "./store";

const MAX_BODY = 256 * 1024;
export type WebhookResult = { status: number; body: Record<string, unknown> };

/**
 * Inbound webhook pipeline: size limit -> source lookup -> authenticity -> replay check -> parse -> ingest.
 * Verification always uses the real connector, even when the source polls in mock mode.
 * Failure responses are deliberately uninformative; the reason is written to the audit log instead.
 */
export async function handleWebhook(db: Db, key: string, input: { rawBody: string; headers: Headers; url: URL }, now = new Date()): Promise<WebhookResult> {
  if (Buffer.byteLength(input.rawBody) > MAX_BODY) return { status: 413, body: { error: "payload too large" } };
  const [source] = /^[a-z0-9-]{1,64}$/.test(key) ? await db.select().from(schema.sources).where(eq(schema.sources.key, key)) : [];
  const connector = source?.enabled ? liveConnector(source.kind) : undefined;
  if (!source || !connector?.verifyWebhook || !connector.parseWebhook) return { status: 404, body: { error: "not found" } };
  const ctx = await buildContext(db, source, now);
  const verdict = connector.verifyWebhook(ctx, input);
  if (!verdict.ok) {
    await audit(db, "webhook", "webhook.rejected", { type: "source", id: source.id }, { reason: verdict.reason });
    return { status: verdict.status === 503 ? 503 : 401, body: { error: verdict.status === 503 ? "webhook not configured" : "unauthorised" } };
  }
  if (verdict.deliveryId) {
    const fresh = await db.insert(schema.webhookDeliveries).values({ sourceId: source.id, deliveryId: verdict.deliveryId.slice(0, 200) }).onConflictDoNothing().returning();
    if (!fresh.length) return { status: 200, body: { accepted: 0, duplicate: true } }; // replayed delivery: acknowledge, do nothing
  }
  let events;
  try { events = connector.parseWebhook(ctx, input); } catch { return { status: 400, body: { error: "unprocessable payload" } }; }
  const res = await ingestEvents(db, source, events, ctx.settings);
  await db.update(schema.sources).set({ lastRecordAt: now, lastSuccessAt: now, lastAttemptAt: now, status: "healthy", recordsRetrieved: source.recordsRetrieved + res.retrieved, recordsProcessed: source.recordsProcessed + res.created }).where(eq(schema.sources.id, source.id));
  if (res.created) await enqueue(db, "reconcile_open", {}, { dedupeKey: `reconcile:${Math.floor(now.getTime() / 60000)}` });
  return { status: 202, body: { accepted: res.created, duplicates: res.duplicates } };
}
