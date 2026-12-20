import { ConnectorError } from "@/lib/http";
import { hmacHex, safeEqual, verifyLeadflowSignature } from "@/lib/crypto";
import { createHmac } from "node:crypto";
import type { NormalisedEvent, OriginalSource } from "@/domain/types";
import { ORIGINAL_SOURCES } from "@/domain/types";
import { flatten, looseToEvent, parseCsv } from "./loose";
import type { Connector, SyncContext, WebhookInput } from "./types";

function bodyToRecord(input: WebhookInput): Record<string, string> {
  const ct = input.headers.get("content-type") ?? "";
  if (ct.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(input.rawBody));
  try { return flatten(JSON.parse(input.rawBody)); } catch { throw new ConnectorError("protocol", "Body is neither JSON nor form-encoded"); }
}

/**
 * Leadpages. Verified integration paths: account webhooks ("form submitted" event), the leads CSV
 * export, and lead-notification emails (parsed by the mailbox connector).
 *
 * The Leadpages developer documentation also lists a REST API for form submissions, but its base
 * URL, pagination and response fields could not be confirmed from official documentation in the
 * build environment, so no polling client is implemented — see docs/INTEGRATIONS.md.
 *
 * Webhook verification: if a secret key is set in Leadpages, requests are HMAC-SHA256 signed. The
 * header name must be confirmed from a test delivery and entered as `signatureHeader`. Without a
 * verified signature the endpoint requires the unguessable ?token= value instead.
 */
export const leadpagesConnector: Connector = {
  describe: () => ({
    live: true,
    config: [{ key: "signatureHeader", label: "Signature header name", help: "Copy from a Leadpages test delivery; leave blank to use the URL token only" }],
    secrets: [{ key: "webhookSecret", label: "Leadpages webhook secret key" }, { key: "urlToken", label: "URL token (append ?token=… to the webhook URL)" }],
    notes: "Webhooks, CSV import and notification emails are supported. REST polling is not implemented until the API contract is verified.",
  }),
  verifyWebhook(ctx, input) {
    const header = String(ctx.source.config.signatureHeader ?? "").trim().toLowerCase();
    const secret = ctx.secrets.webhookSecret;
    if (header && secret) {
      const got = (input.headers.get(header) ?? "").replace(/^sha256=/i, "").trim();
      const hex = hmacHex(secret, input.rawBody), b64 = createHmac("sha256", secret).update(input.rawBody).digest("base64");
      return got && (safeEqual(got.toLowerCase(), hex) || safeEqual(got, b64)) ? { ok: true } : { ok: false, status: 401, reason: "signature mismatch" };
    }
    const want = ctx.secrets.urlToken, token = input.url.searchParams.get("token") ?? "";
    if (!want) return { ok: false, status: 503, reason: "no webhook verification configured" };
    return safeEqual(want, token) ? { ok: true } : { ok: false, status: 401, reason: "bad token" };
  },
  parseWebhook(ctx, input) {
    const rec = bodyToRecord(input);
    const event = rec.event ?? rec.type ?? rec.event_type;
    if (event && !/form/i.test(event)) return []; // page published/updated/deleted events are not enquiries
    return [looseToEvent(rec, { originalSource: "leadpages", channel: "leadpages_webhook", now: ctx.now, idPrefix: "lp:" })];
  },
};

/** Custom webhooks: any system that can sign with the LeadFlow scheme (see SECURITY.md). */
export const webhookConnector: Connector = {
  describe: () => ({
    live: true,
    config: [{ key: "originalSource", label: "Original source", help: Object.keys(ORIGINAL_SOURCES).join(" | ") }],
    secrets: [{ key: "webhookSecret", label: "Signing secret" }],
    notes: "POST JSON to /api/webhooks/{key} with X-LeadFlow-Signature and X-LeadFlow-Delivery headers.",
  }),
  verifyWebhook(ctx, input) {
    if (!ctx.secrets.webhookSecret) return { ok: false, status: 503, reason: "webhook secret not configured" };
    const v = verifyLeadflowSignature(input.headers.get("x-leadflow-signature"), input.rawBody, ctx.secrets.webhookSecret, ctx.now.getTime());
    if (!v.ok) return { ok: false, status: 401, reason: v.reason };
    const deliveryId = input.headers.get("x-leadflow-delivery") ?? undefined;
    return deliveryId ? { ok: true, deliveryId } : { ok: false, status: 400, reason: "missing delivery id" };
  },
  parseWebhook(ctx, input) {
    const o = String(ctx.source.config.originalSource ?? "webhook");
    return [looseToEvent(bodyToRecord(input), { originalSource: (o in ORIGINAL_SOURCES ? o : "webhook") as OriginalSource, channel: "webhook", now: ctx.now })];
  },
};

/** CSV sources have no pull or push: rows arrive through an authenticated upload in the UI. */
export const csvConnector: Connector = {
  describe: () => ({ live: true, config: [{ key: "originalSource", label: "Original source of the rows", help: Object.keys(ORIGINAL_SOURCES).join(" | ") }], secrets: [], notes: "Upload a controlled export (for example the Leadpages leads CSV) from Source Connections." }),
};

/** Rows from a controlled export (CSV text or an Excel workbook) go through the same mapping, de-duplication and reconciliation. */
export function rowsToEvents(rows: Record<string, string>[], ctx: Pick<SyncContext, "source" | "now">): NormalisedEvent[] {
  const o = String(ctx.source.config.originalSource ?? "csv");
  return rows.map((row) => looseToEvent(row, { originalSource: (o in ORIGINAL_SOURCES ? o : "csv") as OriginalSource, channel: "csv", now: ctx.now, idPrefix: "csv:" }));
}
export const csvToEvents = (text: string, ctx: Pick<SyncContext, "source" | "now">) => rowsToEvents(parseCsv(text), ctx);
