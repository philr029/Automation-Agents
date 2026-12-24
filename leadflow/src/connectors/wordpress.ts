import { ConnectorError, httpJson, assertSafeUrl } from "@/lib/http";
import { verifyLeadflowSignature } from "@/lib/crypto";
import { clip } from "@/lib/normalise";
import type { NormalisedEvent } from "@/domain/types";
import { looseToEvent } from "./loose";
import type { Connector, SyncContext, SyncResult } from "./types";

/** Shape returned by the LeadFlow Connector WordPress plugin (wordpress-plugin/leadflow-connector). */
export type WpSubmission = {
  id: number | string; hash?: string; channel?: string; form_title?: string; submitted_at: string; status?: string; spam?: boolean;
  subject?: string; from_name?: string; from_email?: string; fields?: Record<string, unknown>; url?: string; consent?: Record<string, unknown>;
  origin?: "flamingo" | "cf7";
};

export function submissionToEvent(s: WpSubmission, site: string, now: Date): NormalisedEvent {
  const fields = Object.fromEntries(Object.entries(s.fields ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v ?? "")]));
  const loose = looseToEvent(fields, { originalSource: "wordpress_form", channel: s.origin === "cf7" ? "cf7_webhook" : "flamingo", now });
  const refs: Record<string, string> = {};
  // CF7 passes its posted-data hash to Flamingo (_hash), so the same submission seen via webhook and via Flamingo shares this key.
  if (s.hash) refs.cf7Hash = `${site}:${s.hash}`;
  if (s.origin !== "cf7") refs.flamingoId = `${site}:${s.id}`;
  const failed = s.status === "mail_failed";
  return {
    ...loose,
    sourceRecordId: s.origin === "cf7" ? `cf7:${s.hash ?? s.id}` : `flamingo:${s.id}`,
    occurredAt: new Date(s.submitted_at), inferred: undefined,
    website: site, formName: s.form_title ?? s.channel,
    contact: { ...loose.contact, name: loose.contact.name ?? s.from_name, email: loose.contact.email ?? s.from_email },
    description: loose.description ?? clip(s.subject, 500),
    consent: s.consent && Object.keys(s.consent).length ? s.consent : loose.consent,
    link: s.origin === "cf7" ? s.url : `https://${site}/wp-admin/admin.php?page=flamingo_inbound&post=${s.id}&action=edit`,
    refs, category: s.spam ? "spam" : undefined, categoryConfidence: s.spam ? 0.9 : undefined, categoryReasons: s.spam ? ["flagged as spam on the website"] : undefined,
    extraction: { method: "structured", confidence: 1 },
    meta: { submissionStatus: s.status, pageUrl: s.url, ...(failed ? { mailFailed: true } : {}) },
  };
}

/**
 * WordPress sites are reached only through the LeadFlow Connector plugin:
 *   GET https://{site}/wp-json/leadflow/v1/submissions   (read-only, Application Password, dedicated capability)
 * Flamingo and Contact Form 7 expose no REST route for stored submissions, and the WordPress
 * database is never exposed to this application.
 */
export const wordpressConnector: Connector = {
  describe: () => ({
    live: true,
    config: [{ key: "site", label: "Site host", help: "e.g. www.example.co.uk (https only)" }, { key: "expectsEmailNotification", label: "Forms on this site send an email notification (true/false)" }],
    secrets: [{ key: "username", label: "WordPress service account username" }, { key: "appPassword", label: "Application Password" }, { key: "webhookSecret", label: "Webhook signing secret (shared with the plugin)" }],
    notes: "Install the LeadFlow Connector plugin on the site. It exposes Flamingo inbound messages read-only to one service account and can push signed Contact Form 7 submission events.",
  }),

  async sync(ctx: SyncContext): Promise<SyncResult> {
    const site = String(ctx.source.config.site ?? "").trim().toLowerCase();
    if (!site) throw new ConnectorError("config", "No site configured");
    const base = assertSafeUrl(`https://${site}`);
    if (!ctx.secrets.username || !ctx.secrets.appPassword) throw new ConnectorError("config", "WordPress service account credentials are not stored");
    const headers = { Authorization: `Basic ${Buffer.from(`${ctx.secrets.username}:${ctx.secrets.appPassword}`).toString("base64")}` };
    const cp = (ctx.source.checkpoint ?? {}) as { after?: string };
    const after = ctx.range?.from ?? (cp.after ? new Date(cp.after) : new Date(ctx.now.getTime() - 30 * 86400_000));
    const events: NormalisedEvent[] = [];
    let newest = after;
    for (let page = 1; page <= 500; page++) {
      const q = new URLSearchParams({ after: after.toISOString(), per_page: "100", page: String(page), ...(ctx.range ? { before: ctx.range.to.toISOString() } : {}) });
      const { data } = await httpJson<{ items: WpSubmission[]; total_pages: number }>(`${base.origin}/wp-json/leadflow/v1/submissions?${q}`, { headers, fetchImpl: ctx.fetchImpl });
      if (!data || !Array.isArray(data.items)) throw new ConnectorError("protocol", "Unexpected response — is the LeadFlow Connector plugin active?");
      for (const s of data.items) {
        const ev = submissionToEvent(s, site, ctx.now);
        if (ev.occurredAt > newest) newest = ev.occurredAt;
        events.push(ev);
      }
      if (page >= (data.total_pages ?? 1)) break;
    }
    // Overlap by one second: the plugin's `after` filter is inclusive and ingestion is idempotent.
    return { events, checkpoint: ctx.range ? undefined : { after: new Date(newest.getTime() - 1000).toISOString() } };
  },

  verifyWebhook(ctx, input) {
    if (!ctx.secrets.webhookSecret) return { ok: false, status: 503, reason: "webhook secret not configured" };
    const v = verifyLeadflowSignature(input.headers.get("x-leadflow-signature"), input.rawBody, ctx.secrets.webhookSecret, ctx.now.getTime());
    if (!v.ok) return { ok: false, status: 401, reason: v.reason };
    const deliveryId = input.headers.get("x-leadflow-delivery") ?? undefined;
    return deliveryId ? { ok: true, deliveryId } : { ok: false, status: 400, reason: "missing delivery id" };
  },
  parseWebhook(ctx, input) {
    const b = JSON.parse(input.rawBody) as { submission?: WpSubmission };
    if (!b.submission?.submitted_at) throw new ConnectorError("protocol", "submission missing");
    return [submissionToEvent({ ...b.submission, origin: "cf7" }, String(ctx.source.config.site ?? ""), ctx.now)];
  },
};
