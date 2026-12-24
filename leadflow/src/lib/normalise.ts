/** Deterministic normalisation and similarity helpers. Pure functions. */

export const normEmail = (v?: string | null): string | undefined => {
  const s = (v ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : undefined;
};

/** Digits only; UK numbers reduced to national significant number so +44 7700… equals 07700…. */
export const normPhone = (v?: string | null): string | undefined => {
  let d = (v ?? "").replace(/\(0\)/g, "").replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("44")) d = d.slice(2);
  d = d.replace(/^0+/, "");
  return d.length >= 7 && d.length <= 15 ? d : undefined;
};

export const normName = (v?: string | null): string | undefined => {
  const s = (v ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\b(mr|mrs|ms|miss|dr|ltd|limited|plc|llp|inc|co)\b/g, " ").replace(/\s+/g, " ").trim();
  return s || undefined;
};

const STOP = new Set("the a an and or of to in on for with is are was be i we you it this that my our your please thanks thank regards hi hello dear from have has would like can could about at as by not".split(" "));
export const tokens = (v?: string | null): Set<string> =>
  new Set((v ?? "").toLowerCase().replace(/[^a-z0-9£ ]+/g, " ").split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t)));

/** Overlap coefficient: how much of the shorter text is contained in the longer. 0..1, or null if either is empty. */
export function contentSimilarity(a?: string | null, b?: string | null): number | null {
  const A = tokens(a), B = tokens(b);
  if (A.size < 3 || B.size < 3) return null;
  let hit = 0;
  for (const t of A) if (B.has(t)) hit++;
  return hit / Math.min(A.size, B.size);
}

/** Token-set similarity for short names. */
export function nameSimilarity(a?: string | null, b?: string | null): number {
  const A = new Set((normName(a) ?? "").split(" ").filter(Boolean)), B = new Set((normName(b) ?? "").split(" ").filter(Boolean));
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const t of A) if (B.has(t)) hit++;
  return hit / Math.max(A.size, B.size);
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|li|h\d|table)>/gi, "\n").replace(/<\/t[dh]>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n").trim();
}

export const clip = (s: string | undefined | null, n: number) => (s && s.length > n ? s.slice(0, n) + "…" : s ?? undefined);
export const minutesBetween = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime()) / 60000;

export function validateContact(c: { name?: string | null; email?: string | null; phone?: string | null; description?: string | null }) {
  const out: { field: string; ok: boolean; message: string }[] = [];
  const e = normEmail(c.email), p = normPhone(c.phone);
  out.push({ field: "email", ok: !!e, message: c.email ? (e ? "Valid format" : "Email address is not a valid format") : "No email address supplied" });
  out.push({ field: "phone", ok: !!p, message: c.phone ? (p ? "Valid format" : "Telephone number is not a plausible length") : "No telephone number supplied" });
  out.push({ field: "name", ok: !!normName(c.name), message: normName(c.name) ? "Present" : "No contact name supplied" });
  out.push({ field: "description", ok: !!c.description?.trim(), message: c.description?.trim() ? "Present" : "No enquiry text supplied" });
  out.push({ field: "contactable", ok: !!(e || p), message: e || p ? "At least one usable contact method" : "No usable contact method (email or telephone)" });
  return out;
}
