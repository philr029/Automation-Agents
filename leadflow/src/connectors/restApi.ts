import { ConnectorError, assertSafeUrl, httpJson } from "@/lib/http";
import type { NormalisedEvent, OriginalSource } from "@/domain/types";
import { ORIGINAL_SOURCES } from "@/domain/types";
import { flatten, looseToEvent } from "./loose";
import type { Connector } from "./types";

/**
 * Generic REST lead source: polls a custom or line-of-business API that returns a JSON list of
 * enquiries. Nothing about the remote API is assumed: the administrator supplies the path, where
 * the list sits in the response and, optionally, the query parameter that filters by time.
 * Read-only (GET). Field names are matched loosely, exactly as for custom webhooks and CSV imports.
 */
export const restApiConnector: Connector = {
  describe: () => ({
    live: true,
    config: [
      { key: "baseUrl", label: "Base URL", help: "https only, e.g. https://api.example.com" },
      { key: "path", label: "Path that lists enquiries", help: "e.g. /v1/enquiries" },
      { key: "itemsPath", label: "Where the list is in the response", help: "Dot path such as data.items. Blank = the response itself is the list" },
      { key: "sinceParam", label: "Query parameter for 'changed since'", help: "Optional. Sent as an ISO 8601 time, e.g. updated_since" },
      { key: "auth", label: "Authentication", help: "none | bearer | header" },
      { key: "headerName", label: "Header name (for header auth)", help: "e.g. X-Api-Key" },
      { key: "originalSource", label: "Original source", help: Object.keys(ORIGINAL_SOURCES).join(" | ") },
    ],
    secrets: [{ key: "token", label: "Token or API key (read-only access is sufficient)" }],
    notes: "Each record needs a stable id field (id, uuid or reference) so re-polling never creates duplicates.",
  }),
  async sync(ctx) {
    const cfg = ctx.source.config as Record<string, string | undefined>;
    const base = assertSafeUrl(String(cfg.baseUrl ?? "")), path = String(cfg.path ?? "");
    if (!path.startsWith("/")) throw new ConnectorError("config", "The path must start with /");
    const url = new URL(base.pathname.replace(/\/$/, "") + path, base.origin);
    if (url.origin !== base.origin) throw new ConnectorError("config", "The path would leave the configured host");
    const cp = ctx.source.checkpoint as { since?: string } | null;
    // Overlap the previous poll by five minutes; duplicates are discarded by record id on ingest.
    const since = ctx.range?.from ?? (cp?.since ? new Date(new Date(cp.since).getTime() - 5 * 60_000) : undefined);
    if (cfg.sinceParam && since) url.searchParams.set(cfg.sinceParam, since.toISOString());
    const headers: Record<string, string> = { accept: "application/json" }, auth = (cfg.auth ?? "none").toLowerCase();
    if (auth === "bearer") headers.authorization = `Bearer ${ctx.secrets.token ?? ""}`;
    else if (auth === "header") { if (!/^[A-Za-z0-9-]{1,60}$/.test(cfg.headerName ?? "")) throw new ConnectorError("config", "Header authentication needs a valid header name"); headers[cfg.headerName!] = ctx.secrets.token ?? ""; }
    else if (auth !== "none") throw new ConnectorError("config", `Unknown authentication type “${auth}”`);
    if (auth !== "none" && !ctx.secrets.token) throw new ConnectorError("config", "No token is stored for this source");
    const { data } = await httpJson<unknown>(url.toString(), { headers, fetchImpl: ctx.fetchImpl });
    let list: unknown = data;
    for (const seg of String(cfg.itemsPath ?? "").split(".").filter(Boolean)) list = list && typeof list === "object" ? (list as Record<string, unknown>)[seg] : undefined;
    // A response without the expected list is a failure, never "no enquiries".
    if (!Array.isArray(list)) throw new ConnectorError("protocol", `The response did not contain a list${cfg.itemsPath ? ` at “${cfg.itemsPath}”` : ""}`);
    const originalSource = (cfg.originalSource && cfg.originalSource in ORIGINAL_SOURCES ? cfg.originalSource : "webhook") as OriginalSource;
    const events: NormalisedEvent[] = [];
    let skipped = 0;
    for (const item of list.slice(0, 1000)) {
      if (!item || typeof item !== "object") { skipped++; continue; }
      const rec = flatten(item), idKey = Object.keys(rec).find((k) => /^(id|uuid|reference|ref|record_?id|enquiry_?id|lead_?id)$/i.test(k));
      if (!idKey) { skipped++; continue; } // without a stable id a re-poll would duplicate the enquiry
      const e = looseToEvent(rec, { originalSource, channel: "rest_api", now: ctx.now, idPrefix: `rest:${ctx.source.key}:` });
      if (ctx.range && (e.occurredAt < ctx.range.from || e.occurredAt > ctx.range.to)) continue;
      events.push(e);
    }
    return { events, checkpoint: ctx.range ? undefined : { since: ctx.now.toISOString() }, skipped, note: skipped ? `${skipped} record(s) had no id field and were skipped` : undefined };
  },
};
