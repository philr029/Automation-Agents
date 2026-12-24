/** Pure calculators for the free tools. Every assumption is an input the visitor can see and change. */
export type Money = { low: number; high: number };
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(n) ? n : a));
export function aiRoi(i: { people: number; hoursSaved: number; hourlyCost: number; adoption: number; licence: number; setup: number; training: number }) {
  const people = clamp(i.people, 0, 100000), weeks = 44, adoption = clamp(i.adoption, 0, 100) / 100;
  const hours = people * adoption * clamp(i.hoursSaved, 0, 40) * weeks, benefit = hours * clamp(i.hourlyCost, 0, 1000);
  const running = people * clamp(i.licence, 0, 10000) * 12, once = clamp(i.setup, 0, 1e7) + people * clamp(i.training, 0, 10000);
  const net = benefit - running - once, monthly = (benefit - running) / 12;
  return { hours: Math.round(hours), benefit: Math.round(benefit), cost: Math.round(running + once), net: Math.round(net), roi: running + once > 0 ? Math.round((net / (running + once)) * 100) : null, paybackMonths: monthly > 0 ? Math.round((once / monthly) * 10) / 10 : null };
}
export function automationSavings(i: { runsPerWeek: number; minutes: number; hourlyCost: number; automated: number; errorRate: number; errorCost: number; build: number; running: number }) {
  const runs = clamp(i.runsPerWeek, 0, 1e6) * 52, share = clamp(i.automated, 0, 100) / 100;
  const hours = (runs * clamp(i.minutes, 0, 6000) * share) / 60, time = hours * clamp(i.hourlyCost, 0, 1000), errors = runs * (clamp(i.errorRate, 0, 100) / 100) * share * clamp(i.errorCost, 0, 1e6);
  const running = clamp(i.running, 0, 1e6) * 12, yearly = time + errors - running, build = clamp(i.build, 0, 1e7);
  return { hours: Math.round(hours), time: Math.round(time), errors: Math.round(errors), yearly: Math.round(yearly), firstYear: Math.round(yearly - build), paybackMonths: yearly > 0 ? Math.round((build / (yearly / 12)) * 10) / 10 : null };
}
/** Scheme fees published for Cyber Essentials self-assessment, excluding VAT. See CONTENT_REGISTER.md for the source and review date. */
export const ceFee = (employees: number) => (employees <= 9 ? 320 : employees <= 49 ? 440 : employees <= 249 ? 500 : 600);
export type CostInput = { frameworks: string[]; employees: number; dayRate: number; position: "starting" | "some" | "most" };
/** A planning range only. Internal days are our estimate; certification body fees for ISO are deliberately not guessed. */
export function complianceCost(i: CostInput, prices: Record<string, number>) {
  const size = i.employees <= 25 ? 1 : i.employees <= 100 ? 1.5 : i.employees <= 250 ? 2.2 : 3.2, start = { starting: 1, some: 0.7, most: 0.4 }[i.position], rate = clamp(i.dayRate, 0, 2000);
  const base: Record<string, { days: [number, number]; price?: string; label: string }> = { "cyber-essentials": { days: [3, 8], price: "ce-readiness", label: "Cyber Essentials" }, "cyber-essentials-plus": { days: [3, 7], price: "ce-plus-prep", label: "Cyber Essentials Plus" }, "iso-9001": { days: [20, 40], price: "iso-9001-gap", label: "ISO 9001" }, "iso-27001": { days: [35, 70], price: "iso-27001-gap", label: "ISO 27001" }, "iso-42001": { days: [25, 55], price: "iso-42001-readiness", label: "ISO 42001" } };
  const lines = i.frameworks.filter((f) => base[f]).map((f) => {
    const b = base[f]!, days: [number, number] = [Math.max(1, Math.round(b.days[0] * size * start)), Math.max(1, Math.round(b.days[1] * size * start))];
    return { code: f, label: b.label, days, internal: { low: days[0] * rate, high: days[1] * rate }, support: prices[b.price!] ?? 0, thirdParty: f === "cyber-essentials" ? ceFee(i.employees) : null };
  });
  const support = lines.reduce((s, l) => s + l.support, 0), third = lines.reduce((s, l) => s + (l.thirdParty ?? 0), 0);
  return { lines, total: { low: lines.reduce((s, l) => s + l.internal.low, 0) + support + third, high: lines.reduce((s, l) => s + l.internal.high, 0) + support + third } as Money, unknownThirdParty: lines.filter((l) => l.thirdParty === null).map((l) => l.label) };
}
/** Fit score for a new lead: size, intent and contactability. Never uses personal characteristics. */
export const leadScore = (l: { employees?: number | null; source: string; phone?: string | null; company?: string | null }) => (l.employees ? (l.employees >= 5 && l.employees <= 500 ? 35 : 10) : 0) + (/booking/i.test(l.source) ? 40 : /contact/i.test(l.source) ? 30 : 20) + (l.company ? 15 : 0) + (l.phone ? 10 : 0);
