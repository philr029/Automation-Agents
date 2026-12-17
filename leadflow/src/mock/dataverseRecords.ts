/** MOCK rows for the synthetic nfx_ tables. Every name, price and date here is invented. */
import type { RecordProvider, RecordRow } from "@/connectors/dataverseRecords";
import { simulateFailure } from "./connectors";

const g = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const c = (value: string | number | boolean | null, label?: string) => ({ value, ...(label ? { label } : {}) });
const day = (base: Date, d: number, h = 9) => { const x = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + d, h)); return x.toISOString(); };

export const MOCK_IDS = { firstAid: g(1), fireMarshal: g(2), leadership: g(3), unapproved: g(4), retired: g(5), publicPrice: g(101), corporatePrice: g(102), customerPrice: g(103), sessionOpen: g(201), sessionFull: g(202), sessionCancelled: g(203) };

export function mockRows(table: string, now: Date): RecordRow[] {
  const P = MOCK_IDS;
  if (table === "nfx_programme") return [
    [P.firstAid, "Emergency First Aid at Work (synthetic)", "EFAW", "One-day course covering emergency first aid in the workplace.", "Assess an incident; give CPR; manage bleeding and shock.", "Example Awards (synthetic)", 1, "None.", "Classroom", true, "Active"],
    [P.fireMarshal, "Fire Marshal Training (synthetic)", "FM01", "Half-day course for nominated fire marshals.", "Understand fire risk; use extinguishers; lead an evacuation.", null, 0.5, null, "Online", true, "Active"],
    [P.leadership, "Team Leader Essentials (synthetic)", "TL20", "Two-day introduction to leading a team.", null, "Sample Institute (synthetic)", 2, "Some supervisory experience.", "Blended", true, "Active"],
    [P.unapproved, "Draft Course Not For Web (synthetic)", "DRAFT1", "Internal draft.", null, null, 1, null, "Classroom", false, "Active"],
    [P.retired, "Retired Course (synthetic)", "OLD9", "No longer offered.", null, null, 1, null, "Classroom", true, "Inactive"],
  ].map(([id, title, code, summary, outcomes, body, days, pre, delivery, web, state]) => ({
    nfx_programmeid: c(id as string), nfx_title: c(title as string), nfx_code: c(code as string), nfx_summary: c(summary as string | null), nfx_outcomes: c(outcomes as string | null),
    nfx_awardingbody: c(body ? 870000000 : null, body as string | undefined), nfx_durationdays: c(days as number), nfx_prerequisites: c(pre as string | null),
    nfx_delivery: c(870000000, delivery as string), nfx_webapproved: c(web as boolean, web ? "Yes" : "No"), statecode: c(state === "Active" ? 0 : 1, state as string), modifiedon: c(day(now, -3)),
  }));
  if (table === "nfx_tariff") return [
    [P.publicPrice, "EFAW standard", P.firstAid, 95, "Public", true], [P.corporatePrice, "EFAW corporate rate", P.firstAid, 80, "Corporate", true],
    [P.customerPrice, "EFAW — Example Client Ltd agreed rate", P.firstAid, 61.5, "Customer specific", true], [g(104), "FM01 standard", P.fireMarshal, 60, "Public", true],
    [g(105), "TL20 standard (not approved)", P.leadership, 420, "Public", false], [g(106), "Draft course price", P.unapproved, 10, "Public", true],
    [g(107), "FM01 expired offer", P.fireMarshal, 45, "Public", true, -30],
  ].map(([id, name, course, amount, audience, web, until]) => ({
    nfx_tariffid: c(id as string), nfx_name: c(name as string), nfx_programmeid: c(course as string), nfx_amount: c(amount as number, `£${(amount as number).toFixed(2)}`), nfx_incvat: c(false, "No"),
    nfx_from: c(day(now, -60)), nfx_until: c(until ? day(now, until as number) : null), nfx_audience: c(870000000, audience as string), nfx_webapproved: c(web as boolean, web ? "Yes" : "No"), transactioncurrencyid: c(g(900), "Pound Sterling"),
  }));
  if (table === "nfx_programmeevent") return [
    [P.sessionOpen, P.firstAid, 14, "Leeds training centre", 12, 8, "Scheduled"], [P.sessionFull, P.firstAid, 28, "Leeds training centre", 12, 12, "Scheduled"],
    [P.sessionCancelled, P.fireMarshal, 10, "Online", 20, 3, "Cancelled"], [g(204), P.fireMarshal, 21, "Online", 20, 5, "Scheduled"], [g(205), P.unapproved, 7, "Leeds training centre", 10, 0, "Scheduled"], [g(206), P.firstAid, -5, "Leeds training centre", 12, 9, "Scheduled"],
  ].map(([id, course, d, venue, places, taken, status]) => ({
    nfx_programmeeventid: c(id as string), nfx_name: c(`Event ${id}`), nfx_programmeid: c(course as string), nfx_start: c(day(now, d as number)), nfx_end: c(day(now, d as number, 16)), nfx_venue: c(venue as string),
    nfx_delivery: c(870000000, venue === "Online" ? "Online" : "Classroom"), nfx_places: c(places as number), nfx_placestaken: c(taken as number), statuscode: c(1, status as string),
  }));
  return [];
}

export const mockRecordProvider: RecordProvider = {
  async list(ctx, table, columns) {
    simulateFailure(ctx);
    return mockRows(table.logicalName, ctx.now).map((r) => Object.fromEntries(columns.map((col) => [col.name, r[col.name] ?? { value: null }])));
  },
};
