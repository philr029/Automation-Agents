/** Data quality findings for the synchronised catalogue, and a labelled estimate of time saved. Read-only. */
import { and, eq, gte, inArray } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { eligibility } from "./catalog";

const { catalogRecords, entityMappings, publications, bookingRequests, enquiries } = schema;
export type Finding = { severity: "high" | "medium" | "low"; area: string; record: string; issue: string; fix: string };

export async function catalogFindings(db: Db, now = new Date()): Promise<Finding[]> {
  const out: Finding[] = [], rows = (await db.select().from(catalogRecords)).filter((r) => !r.gone), maps = await db.select().from(entityMappings);
  const of = (e: string) => rows.filter((r) => r.entity === e), has = (e: string, f: string) => !!maps.find((m) => m.entity === e)?.columns[f];
  const courses = of("course"), prices = of("price"), sessions = of("session"), courseIds = new Set(courses.map((c) => c.externalId));
  if (maps.some((m) => m.entity === "course") && !has("course", "approvedForWeb")) out.push({ severity: "high", area: "Mapping", record: "Course", issue: "No “Approved for the website” column is mapped, so no course can be published.", fix: "Map it on the Dynamics 365 page." });
  if (maps.some((m) => m.entity === "price") && !has("price", "audience")) out.push({ severity: "high", area: "Mapping", record: "Price", issue: "No Audience column is mapped, so no price can be published.", fix: "Map it on the Dynamics 365 page." });
  const codes = new Map<string, number>();
  for (const c of courses) { const k = String(c.data.code ?? "").trim().toUpperCase(); if (k) codes.set(k, (codes.get(k) ?? 0) + 1); }
  for (const c of courses) {
    const name = String(c.data.title ?? c.externalId), code = String(c.data.code ?? "").trim().toUpperCase();
    if (!c.data.title) out.push({ severity: "high", area: "Course", record: c.externalId, issue: "No title.", fix: "Add a title in Dynamics." });
    if (has("course", "code") && !code) out.push({ severity: "medium", area: "Course", record: name, issue: "No course code.", fix: "Add a code in Dynamics." });
    if (code && (codes.get(code) ?? 0) > 1) out.push({ severity: "medium", area: "Course", record: name, issue: `Course code ${code} is used by more than one course.`, fix: "Make the codes unique in Dynamics." });
    if (has("course", "description") && !c.data.description) out.push({ severity: "low", area: "Course", record: name, issue: "No description.", fix: "Add a description in Dynamics." });
  }
  const pub = await eligibility(db, "price", now), eligibleCourses = (await eligibility(db, "course", now)).eligible;
  for (const [idv, c] of eligibleCourses) if (!pub.blocked && ![...pub.eligible.values()].some((p) => p.course_id === idv)) out.push({ severity: "medium", area: "Price", record: String(c.title), issue: "Approved for the website but has no public price, so the site shows “price on request”.", fix: "Add or approve a public price in Dynamics, if one should be shown." });
  for (const p of prices) {
    const name = `${p.data.courseName ?? p.data.course ?? "?"} — ${p.data.amount ?? "?"}`;
    if (!courseIds.has(String(p.data.course))) out.push({ severity: "medium", area: "Price", record: name, issue: "Refers to a course that was not found.", fix: "Check the price’s course in Dynamics." });
    if (p.data.validTo && new Date(String(p.data.validTo)) < now && p.data.approvedForWeb === true) out.push({ severity: "low", area: "Price", record: name, issue: "Expired but still marked approved for the website. It is not published.", fix: "Clear the approval or extend the date in Dynamics." });
  }
  for (const s of sessions) {
    const name = `${s.data.courseName ?? s.data.course ?? "?"} on ${String(s.data.startsAt ?? "?").slice(0, 10)}`, cap = s.data.capacity, booked = s.data.booked;
    if (typeof cap === "number" && typeof booked === "number" && booked > cap) out.push({ severity: "high", area: "Course date", record: name, issue: `${booked} places booked against a capacity of ${cap}.`, fix: "Correct the capacity or the bookings in Dynamics." });
    if (has("session", "capacity") && typeof cap !== "number") out.push({ severity: "medium", area: "Course date", record: name, issue: "No capacity recorded, so the website cannot show places or take requests.", fix: "Record the capacity in Dynamics." });
    if (!courseIds.has(String(s.data.course))) out.push({ severity: "medium", area: "Course date", record: name, issue: "Refers to a course that was not found.", fix: "Check the date’s course in Dynamics." });
  }
  const rank = { high: 0, medium: 1, low: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || a.area.localeCompare(b.area));
}

/** Minutes assumed per item. These are planning assumptions, not measurements; change them here and the page shows the new basis. */
export const TIME_ASSUMPTIONS = { publishedChange: 6, websiteEnquiry: 3, bookingRequest: 5 } as const;

/** An estimate from observed counts × stated assumptions. Returned with its working so the page can show the method. */
export async function timeSavedEstimate(db: Db, days = 30, now = new Date()) {
  const since = new Date(now.getTime() - days * 86400_000);
  const changes = (await db.select().from(publications).where(and(eq(publications.status, "approved"), gte(publications.decidedAt, since)))).reduce((n, p) => n + p.changes.length, 0);
  const leads = (await db.select({ id: enquiries.id }).from(enquiries).where(and(eq(enquiries.ingestionChannel, "connect_site_form"), gte(enquiries.ingestedAt, since)))).length;
  const bookings = (await db.select({ id: bookingRequests.id }).from(bookingRequests).where(and(inArray(bookingRequests.status, ["pending_review", "accepted", "declined"]), gte(bookingRequests.createdAt, since)))).length;
  const lines = [
    { label: "Catalogue changes published after approval", count: changes, minutes: TIME_ASSUMPTIONS.publishedChange, basis: "retyping one course or price change into the website by hand" },
    { label: "Website enquiries filed automatically", count: leads, minutes: TIME_ASSUMPTIONS.websiteEnquiry, basis: "copying one enquiry from an email into the lead list" },
    { label: "Booking requests received with availability already checked", count: bookings, minutes: TIME_ASSUMPTIONS.bookingRequest, basis: "checking places and replying to one booking email" },
  ];
  return { days, lines, totalMinutes: lines.reduce((n, l) => n + l.count * l.minutes, 0) };
}
