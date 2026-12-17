import { ConnectorError, httpJson, assertSafeUrl } from "@/lib/http";
import { classifyText } from "@/engine/classify";
import { clip, htmlToText } from "@/lib/normalise";
import { safeEqual } from "@/lib/crypto";
import type { NormalisedEvent } from "@/domain/types";
import type { Connector, SyncContext, SyncResult } from "./types";

type Ticket = {
  id: number; subject?: string; description_text?: string; description?: string; status?: number; priority?: number; source?: number; type?: string | null;
  requester_id?: number; responder_id?: number | null; group_id?: number | null; created_at: string; updated_at?: string; tags?: string[]; spam?: boolean;
  custom_fields?: Record<string, unknown>; requester?: { name?: string; email?: string; phone?: string; mobile?: string };
};
const STATUS: Record<number, string> = { 2: "Open", 3: "Pending", 4: "Resolved", 5: "Closed" };
const PRIORITY: Record<number, string> = { 1: "Low", 2: "Medium", 3: "High", 4: "Urgent" };
const SOURCE: Record<number, string> = { 1: "Email", 2: "Portal", 3: "Phone", 7: "Chat", 9: "Feedback Widget", 10: "Outbound Email" };

export function ticketToEvent(t: Ticket, domain: string, customFieldAllowList: string[]): NormalisedEvent {
  const body = t.description_text ?? (t.description ? htmlToText(t.description) : "");
  const c = classifyText({ subject: t.subject, body, tags: t.tags, type: t.type ?? undefined, spamFlag: t.spam });
  const custom = Object.fromEntries(Object.entries(t.custom_fields ?? {}).filter(([k, v]) => customFieldAllowList.includes(k) && v != null));
  return {
    sourceRecordId: String(t.id), originalSource: "freshdesk", ingestionChannel: "freshdesk_api", occurredAt: new Date(t.created_at),
    contact: { name: t.requester?.name, email: t.requester?.email, phone: t.requester?.phone ?? t.requester?.mobile },
    description: clip(`${t.subject ?? ""}\n\n${body}`.trim(), 5000),
    link: `https://${domain}/a/tickets/${t.id}`, refs: { freshdeskTicketId: String(t.id) },
    category: c.category, categoryConfidence: c.confidence, categoryReasons: c.reasons,
    extraction: { method: "structured", confidence: 1 },
    meta: {
      subject: clip(t.subject, 200), status: STATUS[t.status ?? 0] ?? t.status, priority: PRIORITY[t.priority ?? 0] ?? t.priority, channel: SOURCE[t.source ?? 0] ?? t.source,
      type: t.type, agentId: t.responder_id, groupId: t.group_id, tags: t.tags, ...(Object.keys(custom).length ? { customFields: custom } : {}),
    },
  };
}

/**
 * Freshdesk API v2: GET /api/v2/tickets?updated_since=…&include=requester,description
 * Basic auth, API key as the username and "X" as the password. per_page max 100, 300 pages max.
 */
export const freshdeskConnector: Connector = {
  describe: () => ({
    live: true,
    config: [
      { key: "domain", label: "Freshdesk domain", help: "e.g. yourcompany.freshdesk.com" },
      { key: "customFields", label: "Custom fields to keep", help: "Comma-separated custom field names; others are discarded" },
    ],
    secrets: [{ key: "apiKey", label: "API key (of a least-privilege agent)" }, { key: "webhookToken", label: "Webhook shared secret (sent as X-LeadFlow-Token header by the automation rule)" }],
    notes: "Not every ticket is a sales lead: tickets are classified and only sales enquiries are reconciled against Dynamics.",
  }),

  async sync(ctx: SyncContext): Promise<SyncResult> {
    const domain = String(ctx.source.config.domain ?? "").trim().toLowerCase();
    if (!/^[a-z0-9-]+\.freshdesk\.com$/.test(domain)) throw new ConnectorError("config", "domain must look like yourcompany.freshdesk.com");
    if (!ctx.secrets.apiKey) throw new ConnectorError("config", "No Freshdesk API key stored");
    assertSafeUrl(`https://${domain}`);
    const allow = String(ctx.source.config.customFields ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    const cp = (ctx.source.checkpoint ?? {}) as { updatedSince?: string };
    const since = ctx.range?.from ?? (cp.updatedSince ? new Date(cp.updatedSince) : new Date(ctx.now.getTime() - 30 * 86400_000));
    const headers = { Authorization: `Basic ${Buffer.from(`${ctx.secrets.apiKey}:X`).toString("base64")}` };
    const events: NormalisedEvent[] = [];
    let newest = since;
    for (let page = 1; page <= 300; page++) {
      const url = `https://${domain}/api/v2/tickets?updated_since=${encodeURIComponent(since.toISOString())}&include=requester,description&per_page=100&page=${page}`;
      const { data } = await httpJson<Ticket[]>(url, { headers, fetchImpl: ctx.fetchImpl });
      for (const t of data ?? []) {
        const updated = new Date(t.updated_at ?? t.created_at);
        if (updated > newest) newest = updated;
        if (ctx.range && new Date(t.created_at) > ctx.range.to) continue;
        events.push(ticketToEvent(t, domain, allow));
      }
      if (!data || data.length < 100) break;
    }
    return { events, checkpoint: ctx.range ? undefined : { updatedSince: newest.toISOString() } };
  },

  /** Automation-rule webhooks are not signed by Freshdesk, so a shared secret in a custom header is required. */
  verifyWebhook(ctx, input) {
    const want = ctx.secrets.webhookToken, got = input.headers.get("x-leadflow-token") ?? "";
    if (!want) return { ok: false, status: 503, reason: "webhook secret not configured" };
    return safeEqual(want, got) ? { ok: true } : { ok: false, status: 401, reason: "bad token" };
  },
  parseWebhook(ctx, input) {
    // Body shape is defined by the administrator's automation rule; documented in INTEGRATIONS.md.
    const b = JSON.parse(input.rawBody) as { ticket_id?: number | string; subject?: string; description?: string; requester_name?: string; requester_email?: string; requester_phone?: string; created_at?: string; type?: string; tags?: string };
    if (!b.ticket_id) throw new ConnectorError("protocol", "ticket_id missing");
    const domain = String(ctx.source.config.domain ?? "");
    return [ticketToEvent({
      id: Number(b.ticket_id), subject: b.subject, description_text: b.description, type: b.type, tags: b.tags?.split(",").map((x) => x.trim()),
      created_at: b.created_at && !Number.isNaN(Date.parse(b.created_at)) ? b.created_at : ctx.now.toISOString(),
      requester: { name: b.requester_name, email: b.requester_email, phone: b.requester_phone },
    }, domain, [])];
  },
};
