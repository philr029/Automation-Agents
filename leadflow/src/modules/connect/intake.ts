/**
 * What websites send in: enquiries, booking requests, assistant questions and portal look-ups.
 * Every function here is reached only through a signed site request (src/app/api/connect/v1).
 */
import { and, desc, eq, gte, inArray, or } from "drizzle-orm";
import { z } from "zod";
import { type Db, schema } from "@/db/client";
import { ingestEvents } from "@/engine/ingest";
import { enqueue } from "@/jobs/runner";
import { audit, getSettings } from "@/lib/store";
import type { NormalisedEvent } from "@/domain/types";
import { lastGoodSync, published, publicSessions, syncCatalog } from "./catalog";

const { sources, wpSites, webhookDeliveries, catalogRecords, bookingRequests, portalAccess } = schema;
type Site = typeof wpSites.$inferSelect;
const line = (max: number) => z.string().trim().max(max).transform((s) => s.replace(/[\u0000-\u001f]+/g, " "));
const email = z.string().trim().toLowerCase().max(254).email();
const idem = z.string().regex(/^[A-Za-z0-9_-]{16,80}$/);
const guid = z.string().regex(/^[0-9a-fA-F-]{8,80}$/);

/* ───────────── Enquiries ───────────── */

export const leadBody = z.object({
  form: z.string().regex(/^[a-z0-9_-]{1,60}$/), idempotency_key: idem, submitted_at: z.string().datetime().optional(), page_url: z.string().max(500).optional(), consent: z.boolean(),
  fields: z.object({ name: line(120).optional(), email: email.optional(), phone: line(40).optional(), company: line(160).optional(), message: z.string().trim().max(4000).optional(), course_code: line(60).optional() }),
}).refine((b) => b.fields.email || b.fields.phone, "an email address or a phone number is required");

/** The Lead Sources row a site's enquiries are filed under. Created on first use so it appears in monitoring like any other source. */
async function leadSource(db: Db, site: Site) {
  // Looked up by key as well as by the stored id, and inserted without failing on a conflict: two first submissions arriving together must not lose one.
  const key = `site-${site.id.slice(0, 8)}`;
  const find = async () => (await db.select().from(sources).where(site.leadSourceId ? eq(sources.id, site.leadSourceId) : eq(sources.key, key)))[0] ?? (await db.select().from(sources).where(eq(sources.key, key)))[0];
  const existing = await find(); if (existing) return existing;
  await db.insert(sources).values({ key, name: `Website forms — ${site.name}`, kind: "webhook", mode: "live", enabled: true, pollMinutes: 1440, config: { originalSource: "wordpress_form", connectSiteId: site.id }, status: "healthy" }).onConflictDoNothing();
  const s = (await db.select().from(sources).where(eq(sources.key, key)))[0];
  await db.update(wpSites).set({ leadSourceId: s.id }).where(eq(wpSites.id, site.id));
  return s;
}

/** Accept one form submission. The same idempotency key is accepted once, so a plugin can retry safely. */
export async function acceptSiteLead(db: Db, site: Site, raw: unknown, now = new Date()) {
  const b = leadBody.parse(raw), source = await leadSource(db, site);
  const fresh = await db.insert(webhookDeliveries).values({ sourceId: source.id, deliveryId: b.idempotency_key }).onConflictDoNothing().returning();
  if (!fresh.length) return { status: 200, body: { accepted: true, duplicate: true } };
  const at = b.submitted_at ? new Date(b.submitted_at) : now;
  const event: NormalisedEvent = {
    sourceRecordId: `connect:${site.id}:${b.idempotency_key}`, originalSource: "wordpress_form", ingestionChannel: "connect_site_form", occurredAt: at > now ? now : at, website: site.url, formName: b.form,
    contact: { name: b.fields.name || undefined, email: b.fields.email, phone: b.fields.phone || undefined, company: b.fields.company || undefined },
    description: b.fields.message || undefined, productService: b.fields.course_code || undefined, consent: { given: b.consent, recordedAt: now.toISOString(), via: "website form" }, link: b.page_url?.startsWith(site.url) ? b.page_url : undefined,
  };
  try {
    const res = await ingestEvents(db, source, [event], await getSettings(db));
    await db.update(sources).set({ lastRecordAt: now, lastSuccessAt: now, lastAttemptAt: now, status: "healthy", recordsRetrieved: source.recordsRetrieved + res.retrieved, recordsProcessed: source.recordsProcessed + res.created }).where(eq(sources.id, source.id));
    if (res.created) await enqueue(db, "reconcile_open", {}, { dedupeKey: `reconcile:${Math.floor(now.getTime() / 60000)}` });
  } catch (e) {
    // Not stored: forget the key so the plugin's retry is accepted rather than dropped as a duplicate.
    await db.delete(webhookDeliveries).where(and(eq(webhookDeliveries.sourceId, source.id), eq(webhookDeliveries.deliveryId, b.idempotency_key)));
    throw e;
  }
  return { status: 202, body: { accepted: true, id: b.idempotency_key } };
}

/* ───────────── Availability and booking requests ───────────── */

const FRESH_MS = 60_000, HOLD_MS = 48 * 3600_000;
export type Availability = { available: boolean; places_left: number | null; authoritative: boolean; checked_at: number; reason: string };

/**
 * Ask the booking system now. "authoritative" is true only when the course-date table was read
 * successfully within the last minute. Requests already waiting, and ones accepted in the last 48
 * hours (which may not be in Dynamics yet), are subtracted so two people cannot be promised one place.
 */
export async function checkAvailability(db: Db, sessionId: string, places: number, now = new Date()): Promise<Availability> {
  const base = { checked_at: Math.floor(now.getTime() / 1000) };
  const [rec] = await db.select().from(catalogRecords).where(and(eq(catalogRecords.entity, "session"), eq(catalogRecords.externalId, sessionId)));
  if (!rec) return { ...base, available: false, places_left: null, authoritative: false, reason: "Unknown course date" };
  let good = await lastGoodSync(db, "session");
  if (!good || now.getTime() - good.at.getTime() > FRESH_MS) {
    const r = await syncCatalog(db, rec.sourceId, "availability-check", now).catch(() => null);
    if (!r?.results.find((x) => x.entity === "session")?.ok) return { ...base, available: false, places_left: null, authoritative: false, reason: "The booking system could not be reached" };
    good = await lastGoodSync(db, "session");
  }
  const session = (await publicSessions(db, now)).items.find((s) => s.id === sessionId);
  if (!session) return { ...base, available: false, places_left: 0, authoritative: true, reason: "This date is not open for booking" };
  if (session.places_left === null) return { ...base, available: false, places_left: null, authoritative: false, reason: "Capacity is not recorded for this date" };
  const held = (await db.select().from(bookingRequests).where(and(eq(bookingRequests.sessionId, sessionId), or(eq(bookingRequests.status, "pending_review"), and(eq(bookingRequests.status, "accepted"), gte(bookingRequests.decidedAt, new Date(now.getTime() - HOLD_MS)))))))
    .reduce((n, r) => n + r.places, 0);
  const left = Math.max(0, session.places_left - held);
  return { ...base, available: left >= places, places_left: left, authoritative: true, reason: left >= places ? "" : "Not enough places left" };
}

export const bookingBody = z.object({ session_id: guid, places: z.number().int().min(1).max(50), idempotency_key: idem, contact: z.object({ name: line(120).pipe(z.string().min(2)), email, phone: line(40).optional(), company: line(160).optional() }) });
const reference = () => `BR-${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("")}`;
const MESSAGES = { pending_review: "Your request has been received. A member of staff will confirm it. This is not yet a confirmed booking.", unavailable: "There are not enough places left on this date.", unverified: "Availability could not be checked just now, so the request was not placed." };

/** Record a request for places. It is never confirmed here: a person accepts or declines it. */
export async function requestBooking(db: Db, site: Site, raw: unknown, now = new Date()) {
  const b = bookingBody.parse(raw);
  const [dup] = await db.select().from(bookingRequests).where(and(eq(bookingRequests.siteId, site.id), eq(bookingRequests.idempotencyKey, b.idempotency_key)));
  if (dup) return { status: dup.status as keyof typeof MESSAGES, reference: dup.reference, message: MESSAGES[dup.status as keyof typeof MESSAGES] ?? "" };
  const a = await checkAvailability(db, b.session_id, b.places, now);
  const status = !a.authoritative ? "unverified" : a.available ? "pending_review" : "unavailable";
  const session = (await publicSessions(db, now)).items.find((s) => s.id === b.session_id);
  const course = session ? (await published(db, "course")).find((c) => c.externalId === session.course_id) : undefined;
  const [row] = await db.insert(bookingRequests).values({ reference: reference(), siteId: site.id, idempotencyKey: b.idempotency_key, sessionId: b.session_id, courseTitle: course ? String(course.data.title ?? "") : null, startsAt: session?.starts_at ?? null, places: b.places,
    contact: b.contact, status, availability: { authoritative: a.authoritative, placesLeft: a.places_left, checkedAt: now.toISOString(), reason: a.reason || undefined }, createdAt: now }).returning();
  await audit(db, "connect-api", "booking.requested", { type: "booking_request", id: row.id }, { site: site.id, status, places: b.places });
  return { status, reference: row.reference, message: MESSAGES[status] };
}

/** Staff decision. Accepting re-checks availability against the booking system first and refuses if it cannot. */
export async function decideBooking(db: Db, id: string, decision: "accept" | "decline", actor: string, organisation = "", now = new Date()) {
  const [r] = await db.select().from(bookingRequests).where(eq(bookingRequests.id, id));
  if (!r || r.status !== "pending_review") throw new Error("That request is not waiting for a decision.");
  if (decision === "accept") {
    await db.update(bookingRequests).set({ status: "checking" }).where(eq(bookingRequests.id, id)); // do not count this request against itself
    const a = await checkAvailability(db, r.sessionId, r.places, now).finally(() => db.update(bookingRequests).set({ status: "pending_review" }).where(eq(bookingRequests.id, id)));
    if (!a.authoritative) throw new Error(`Not accepted: availability could not be confirmed with the booking system (${a.reason}). Try again when it is reachable.`);
    if (!a.available) throw new Error(`Not accepted: only ${a.places_left ?? 0} place(s) are left and ${r.places} were requested.`);
  }
  const status = decision === "accept" ? "accepted" : "declined";
  await db.update(bookingRequests).set({ status, decidedAt: now, decidedBy: actor, organisation: organisation.trim().slice(0, 160) || r.organisation }).where(eq(bookingRequests.id, id));
  await audit(db, actor, `booking.${status}`, { type: "booking_request", id }, { reference: r.reference });
  return { status, reference: r.reference };
}

/* ───────────── Customer portal ───────────── */

/**
 * Record-level access: a person sees requests made with their own email address, plus requests
 * staff assigned to their organisation. The email must be on the access list and the portal must
 * be switched on for the calling site. Unknown and disabled addresses get the same empty answer.
 */
export async function portalBookings(db: Db, site: Site, raw: unknown) {
  const { email: who } = z.object({ email }).parse(raw);
  const [access] = site.portalEnabled ? await db.select().from(portalAccess).where(and(eq(portalAccess.email, who), eq(portalAccess.enabled, true))) : [];
  if (!access) return { authorised: false, items: [] };
  const rows = await db.select().from(bookingRequests).where(inArray(bookingRequests.status, ["pending_review", "accepted", "declined"])).orderBy(desc(bookingRequests.createdAt)).limit(500);
  const org = access.organisation?.trim().toLowerCase();
  const mine = rows.filter((r) => r.contact.email === who || (org && r.organisation?.trim().toLowerCase() === org)).slice(0, 100);
  await audit(db, "connect-api", "portal.viewed", { type: "site", id: site.id }, { items: mine.length });
  return { authorised: true, items: mine.map((r) => ({ reference: r.reference, course_title: r.courseTitle, starts_at: r.startsAt, places: r.places, status: r.status })) };
}

/* ───────────── Course assistant (rule-based) ───────────── */

const STOP = new Set("a an and are at be can course courses do does for have how i in is it me much of on or the there to what when where which with you your long many any about tell cost price".split(" "));
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 1);
const ESCALATE = "I don’t have that information. Please contact our team and a person will help.";

/**
 * Answers only from the published catalogue. No language model is involved, so it cannot invent a
 * price, date, qualification or accreditation: anything it does not hold is answered with a handover.
 * The question is not stored.
 */
export async function answerQuestion(db: Db, raw: unknown, now = new Date()) {
  const { question } = z.object({ question: z.string().trim().min(2).max(500) }).parse(raw);
  const q = words(question), courses = await published(db, "course");
  const scored = courses.map((c) => {
    const title = words(String(c.data.title ?? "")), code = String(c.data.code ?? "").toLowerCase();
    const hits = q.filter((w) => !STOP.has(w) && (title.includes(w) || w === code)).length;
    return { c, score: code && q.includes(code) ? 10 : hits / Math.max(1, title.filter((w) => !STOP.has(w)).length) };
  }).filter((x) => x.score >= 0.5).sort((a, b) => b.score - a.score);
  if (!scored.length || (scored[1] && scored[1].score === scored[0].score)) {
    const listing = /\b(what|which|list|offer|available)\b/i.test(question) && /\bcourses?\b/i.test(question) && courses.length;
    return listing ? { answer: `We currently list: ${courses.map((c) => c.data.title).slice(0, 12).join("; ")}.`, sources: courses.slice(0, 12).map((c) => ({ type: "course", id: c.externalId, title: String(c.data.title) })), escalate: false, grounded: true }
      : { answer: scored.length ? `I’m not sure which course you mean. ${ESCALATE}` : ESCALATE, sources: [], escalate: true, grounded: true };
  }
  const { c } = scored[0], d = c.data, title = String(d.title), parts: string[] = []; let missing = false;
  const want = (re: RegExp) => re.test(question);
  if (want(/\b(price|cost|fee|how much)\b/i)) {
    const prices = (await published(db, "price")).filter((p) => p.data.course_id === c.externalId);
    if (prices.length) parts.push(`${title} costs ${prices.map((p) => `${p.data.currency ?? ""} ${Number(p.data.amount).toFixed(2)}${p.data.includes_vat === true ? " including VAT" : p.data.includes_vat === false ? " plus VAT" : ""}${p.data.label ? ` (${p.data.label})` : ""}`.trim()).join(" or ")}.`); else missing = true;
  }
  if (want(/\b(when|dates?|next|available|availability|places?|spaces?)\b/i)) {
    const s = await publicSessions(db, now), dates = s.items.filter((x) => x.course_id === c.externalId && x.places_left !== 0).slice(0, 3);
    if (dates.length && !s.stale) parts.push(`Upcoming dates: ${dates.map((x) => `${x.starts_at.slice(0, 10)}${x.location ? ` (${x.location})` : ""}`).join(", ")}. Places are confirmed only when you book.`); else missing = true;
  }
  const field = (re: RegExp, key: string, say: (v: string) => string) => { if (want(re)) { if (d[key]) parts.push(say(String(d[key]))); else missing = true; } };
  field(/\b(how long|duration|days?|hours?)\b/i, "duration", (v) => `Duration: ${v}${/^\d+(\.\d+)?$/.test(v) ? " day(s)" : ""}.`);
  field(/\b(accredit\w*|awarding|certif\w*|qualif\w*)\b/i, d.accreditation ? "accreditation" : "qualification", (v) => `Accreditation or qualification on record: ${v}.`);
  field(/\b(entry|require\w*|prerequisite\w*|need)\b/i, "entry_requirements", (v) => `Entry requirements: ${v}`);
  field(/\b(online|classroom|delivery|delivered|remote|in person)\b/i, "delivery", (v) => `Delivery: ${v}.`);
  if (!parts.length && !missing && d.summary) parts.push(`${title}: ${d.summary}`);
  if (!parts.length) return { answer: ESCALATE, sources: [{ type: "course", id: c.externalId, title }], escalate: true, grounded: true };
  return { answer: parts.join(" ") + (missing ? " I don’t have the rest of what you asked; please contact our team." : ""), sources: [{ type: "course", id: c.externalId, title }], escalate: missing, grounded: true };
}
