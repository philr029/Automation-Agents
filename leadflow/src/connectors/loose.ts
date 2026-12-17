import type { Contact, NormalisedEvent, OriginalSource } from "@/domain/types";
import { sha256 } from "@/lib/crypto";
import { clip } from "@/lib/normalise";

/** Flatten nested JSON to dotted keys (arrays joined) so payloads of unknown shape can be mapped by field name. */
export function flatten(obj: unknown, prefix = "", out: Record<string, string> = {}, depth = 0): Record<string, string> {
  if (obj == null || depth > 6) return out;
  if (Array.isArray(obj)) {
    if (obj.every((v) => typeof v !== "object")) out[prefix] = obj.join(", ");
    else obj.slice(0, 50).forEach((v, i) => flatten(v, `${prefix}.${i}`, out, depth + 1));
  } else if (typeof obj === "object") {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) flatten(v, prefix ? `${prefix}.${k}` : k, out, depth + 1);
  } else out[prefix] = String(obj);
  return out;
}

const leaf = (k: string) => k.toLowerCase().split(".").pop()!.replace(/[^a-z0-9]+/g, "_").replace(/^(your|contact|lead|customer)_/, "");
const PATTERNS: [keyof Contact | "description" | "product" | "form" | "page" | "id" | "time" | "first" | "last" | "consent", RegExp][] = [
  ["email", /^(e_?mail(_address)?)$/], ["phone", /^(phone|tel|telephone|mobile|phone_number|tel_\d+)$/],
  ["first", /^(first_?name|fname|forename)$/], ["last", /^(last_?name|lname|surname)$/],
  ["name", /^(name|full_?name)$/], ["company", /^(company|company_?name|organisation|organization|business)$/],
  ["description", /^(message|enquiry|inquiry|comments?|description|details|how_can_we_help|notes)$/],
  ["product", /^(product|service|subject|interest|interested_in|topic)$/],
  ["form", /^(form|form_?name|form_?title)$/], ["page", /^(page|page_?name|page_?title|landing_?page|page_?url|url)$/],
  ["id", /^(id|submission_?id|lead_?id|uuid|entry_?id)$/], ["time", /^(timestamp|submitted_?at|created_?at|date|time|submission_?date|date_?submitted)$/],
  ["consent", /^(consent|gdpr|marketing_?consent|opt_?in|acceptance|privacy)$/],
];

/**
 * Map a record whose field names we do not control (custom webhooks, CSV exports, third-party
 * webhook payloads) onto the common shape by recognising conventional field names.
 * Unrecognised fields are dropped rather than stored.
 */
export function looseToEvent(record: Record<string, string>, opts: { originalSource: OriginalSource; channel: string; now: Date; idPrefix?: string }): NormalisedEvent {
  const got: Record<string, string> = {}, campaign: Record<string, string> = {};
  for (const [k, raw] of Object.entries(record)) {
    const v = String(raw ?? "").trim();
    if (!v) continue;
    const l = leaf(k);
    if (/^utm_(source|medium|campaign|term|content)$/.test(l)) { campaign[l] = v.slice(0, 200); continue; }
    if (l === "campaign" || l === "campaign_name") { campaign.campaign = v.slice(0, 200); continue; }
    for (const [field, re] of PATTERNS) if (re.test(l) && !got[field]) { got[field] = v; break; }
  }
  const name = got.name ?? ([got.first, got.last].filter(Boolean).join(" ") || undefined);
  const t = got.time ? new Date(/^\d{10}$/.test(got.time) ? Number(got.time) * 1000 : /^\d{13}$/.test(got.time) ? Number(got.time) : got.time) : undefined;
  const validTime = t && !Number.isNaN(t.getTime()) && t.getTime() <= opts.now.getTime() + 300_000;
  const id = got.id ?? sha256(JSON.stringify(Object.entries(record).sort())).slice(0, 32);
  const isUrl = /^https?:\/\//.test(got.page ?? "");
  return {
    sourceRecordId: `${opts.idPrefix ?? ""}${id}`, originalSource: opts.originalSource, ingestionChannel: opts.channel,
    occurredAt: validTime ? t! : opts.now,
    website: isUrl ? new URL(got.page).host : got.form ? got.page : undefined, formName: got.form ?? (isUrl ? undefined : got.page),
    contact: { name, email: got.email, phone: got.phone, company: got.company },
    description: clip(got.description, 5000), productService: clip(got.product, 200),
    campaign: Object.keys(campaign).length ? campaign : undefined,
    consent: got.consent ? { value: got.consent } : undefined,
    link: isUrl ? got.page : undefined,
    refs: got.id ? { submissionId: got.id } : undefined,
    extraction: { method: "structured", confidence: got.email || got.phone ? 0.9 : 0.5 },
    inferred: validTime ? undefined : ["occurredAt"],
  };
}

/** Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string, maxRows = 20_000): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
      if (rows.length > maxRows) throw new Error(`CSV has more than ${maxRows} rows`);
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  const [header, ...body] = rows;
  if (!header) return [];
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), r[i] ?? ""])));
}

/** Neutralise spreadsheet formula injection when exporting user-supplied text to CSV. */
export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const cell = (v: unknown) => {
    let s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n";
}
