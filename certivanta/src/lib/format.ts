export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const addMonths = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"), day = x.getUTCDate(); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n); x.setUTCDate(Math.min(day, new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate())); return x.toISOString().slice(0, 10); };
export const fmtDate = (d: string | Date | null | undefined) => (d ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" }).format(typeof d === "string" ? new Date(d.length === 10 ? d + "T12:00:00Z" : d) : d) : "");
export const fmtDateTime = (d: string | Date) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }).format(new Date(d));
export const gbp = (n: number | null | undefined, dp?: number) => (n == null ? "" : new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", minimumFractionDigits: dp ?? (Number.isInteger(n) ? 0 : 2), maximumFractionDigits: dp ?? (Number.isInteger(n) ? 0 : 2) }).format(n));
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

/** Fills {{placeholders}}. Anything unknown stays visible in square brackets so it is not missed. */
export function fillTemplate(body: string, v: Record<string, string>) { return body.replace(/\{\{(\w+)\}\}/g, (_, k: string) => v[k] ?? `[${k.replaceAll("_", " ")}]`); }
