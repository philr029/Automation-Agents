const LABELS: Record<string, string> = { info: "Informational", p1: "P1 Critical", p2: "P2 High", p3: "P3 Medium", p4: "P4 Low", doing: "In progress", todo: "To do", in_scope: "In scope", ptes: "PTES", owasp_wstg: "OWASP WSTG", nist_800_115: "NIST SP 800-115", api: "API", tryhackme: "TryHackMe", hackthebox: "Hack The Box", cve: "CVE", mfa: "MFA", windows_evtx: "Windows Event Log", windows_xml: "Windows event XML", entra_signin: "Entra sign-ins", m365_audit: "Microsoft 365 audit", csv: "CSV", json: "JSON", pdf: "PDF", docx: "Word", src_ip: "Source address", dst_ip: "Destination address", ai: "Forge AI" };
export const words = (s?: string | null) => (s ? (LABELS[s] ?? (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, " ")) : "");

export const day = (d?: string | null) => (d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–");
export const time = (d?: string | null, seconds = false) => (d ? new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}) }) : "–");
export const utc = (d?: string | null) => (d ? new Date(d).toISOString().replace("T", " ").slice(0, 19) + "Z" : "–");
export function ago(d?: string | null): string {
  if (!d) return "never";
  const s = (Date.now() - +new Date(d)) / 1000, f = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" }), abs = Math.abs(s);
  for (const [unit, size] of [["day", 86400], ["hour", 3600], ["minute", 60]] as const) if (abs >= size) return f.format(-Math.round(s / size), unit);
  return "just now";
}
export const bytes = (n?: number | null) => { if (n == null) return "–"; const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0; while (n! >= 1024 && i < 4) { n! /= 1024; i++; } return `${i && n! < 10 ? n!.toFixed(1) : Math.round(n!)} ${u[i]}`; };
export const num = (n?: number | null) => (n ?? 0).toLocaleString("en-GB");
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const today = () => { const d = new Date(); return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const overdue = (d?: string | null) => !!d && d < today();
export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
