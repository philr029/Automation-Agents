import { resolveMx as dnsResolveMx } from "node:dns/promises";
import { eq } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import type { Enrichment } from "@/domain/types";
import { normEmail } from "@/lib/normalise";
import { assertOutboundAllowed } from "@/lib/http";
import { safeFetch, type SafeFetchDeps } from "@/lib/safeFetch";
import { audit, getSettings } from "@/lib/store";

/** Common consumer mail providers. Not exhaustive: an unlisted domain is treated as a business domain, which is a guess and is labelled as one. */
const FREE_MAIL = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com", "live.co.uk", "msn.com", "yahoo.com", "yahoo.co.uk", "ymail.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "gmx.co.uk", "mail.com", "btinternet.com", "btopenworld.com", "sky.com", "virginmedia.com", "talktalk.net", "ntlworld.com", "blueyonder.co.uk", "tiscali.co.uk", "zoho.com"]);
const DISPOSABLE = new Set(["mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "temp-mail.org", "yopmail.com", "trashmail.com", "sharklasers.com", "getnada.com", "maildrop.cc", "dispostable.com", "throwawaymail.com"]);

export function classifyDomain(email?: string | null): { domain?: string; domainType: NonNullable<Enrichment["domainType"]> } {
  const e = normEmail(email), domain = e?.split("@")[1];
  if (!domain) return { domainType: "none" };
  return { domain, domainType: DISPOSABLE.has(domain) ? "disposable" : FREE_MAIL.has(domain) ? "free_mail" : "business" };
}

const SECOND_LEVEL = new Set(["co", "com", "org", "net", "ac", "gov", "ltd", "plc"]);
/** "acme-flooring.co.uk" -> "Acme Flooring". A guess from the domain name, nothing more. */
export function companyFromDomain(domain: string): string {
  const parts = domain.split("."), i = parts.length >= 3 && SECOND_LEVEL.has(parts.at(-2)!) ? parts.length - 3 : parts.length - 2;
  return (parts[Math.max(0, i)] ?? "").split(/[-_]/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
}
const titleOf = (html: string) => html.match(/<title[^>]*>([^<]{1,300})<\/title>/i)?.[1].replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim().slice(0, 120);

export type EnrichDeps = SafeFetchDeps & { resolveMx?: (domain: string) => Promise<{ exchange: string }[]> };
type Subject = { email?: string | null; company?: string | null; website?: string | null };

/**
 * Work out what can be said about an enquiry's email domain. Never changes the enquiry: suggestions are for a person to
 * accept or ignore. An MX record shows that the domain accepts mail, not that this mailbox exists. Website text comes
 * from the internet and is untrusted: only a short plain-text title is kept, and it is never fed to an AI model.
 */
export async function buildEnrichment(e: Subject, cfg: { mxLookup: boolean; websiteCheck: boolean }, now: Date, deps: EnrichDeps = {}): Promise<Enrichment> {
  const { domain, domainType } = classifyDomain(e.email), out: Enrichment = { at: now.toISOString(), domain, domainType, suggestions: [], notes: [] };
  if (!domain) { out.notes.push("No usable email address, so there is no domain to look at."); return out; }
  if (domainType === "disposable") out.notes.push("The address uses a disposable-mailbox provider. Replies may never be read.");
  if (domainType === "free_mail") out.notes.push("A personal mail provider: the domain says nothing about the enquirer's organisation.");
  if (cfg.mxLookup) {
    try {
      if (!deps.resolveMx) assertOutboundAllowed();
      const mx = await Promise.race([(deps.resolveMx ?? dnsResolveMx)(domain), new Promise<never>((_r, rej) => setTimeout(() => rej(new Error("timed out")), 4000))]);
      out.mx = { checked: true, found: mx.length > 0 };
      out.notes.push(mx.length ? "The domain publishes mail servers, so it can receive email. This does not show that this particular mailbox exists." : "The domain publishes no mail servers, so email to it is unlikely to arrive.");
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "ENOTFOUND" || code === "ENODATA") { out.mx = { checked: true, found: false }; out.notes.push("The domain publishes no mail servers, so email to it is unlikely to arrive."); }
      else { out.mx = { checked: false, error: "lookup failed" }; out.notes.push("The mail-server lookup could not be completed, so nothing is concluded from it."); }
    }
  } else out.mx = { checked: false };
  if (domainType === "business") {
    if (!e.company?.trim()) { const c = companyFromDomain(domain); if (c.length > 1) out.suggestions.push({ field: "company", value: c, basis: `Guessed from the email domain ${domain}. Not verified.` }); }
    if (cfg.websiteCheck) {
      const r = await safeFetch(`https://${domain}/`, deps);
      const title = r.ok && r.body && /html/i.test(r.contentType ?? "html") ? titleOf(r.body) : undefined;
      out.website = { checked: true, reachable: r.ok, status: r.status, finalHost: r.finalHost, title, error: r.error };
      if (r.ok && !e.website?.trim()) out.suggestions.push({ field: "website", value: `https://${r.finalHost ?? domain}`, basis: "A website answered at the email domain. It may belong to the mail provider rather than the enquirer; check before using it." });
      if (!r.ok) out.notes.push(`No website was confirmed at the email domain (${r.error ?? `HTTP ${r.status}`}).`);
    } else out.website = { checked: false };
  } else out.website = { checked: false };
  return out;
}

/** Run enrichment for one enquiry at a reviewer's request and store the result beside it. No enquiry field is changed. */
export async function enrichEnquiry(db: Db, id: string, actor: string, deps: EnrichDeps = {}, now = new Date()): Promise<Enrichment | null> {
  const st = await getSettings(db);
  if (!st.enrichment.enabled) return null;
  const [e] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, id));
  if (!e) return null;
  const r = await buildEnrichment(e, st.enrichment, now, deps);
  await db.update(schema.enquiries).set({ enrichment: r }).where(eq(schema.enquiries.id, id));
  await audit(db, actor, "enquiry.enriched", { type: "enquiry", id }, { domainType: r.domainType, mxChecked: !!r.mx?.checked, websiteChecked: !!r.website?.checked, suggestions: r.suggestions.map((s) => s.field) });
  return r;
}
