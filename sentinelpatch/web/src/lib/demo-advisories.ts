import "server-only";
import { readFileSync } from "node:fs";
export type DemoProduct = { key: string; name: string; label: string; publisher: string; versions: [string, string][]; advisories: any[] };
let cached: DemoProduct[] | null = null;
/** Real published records for four well-known programs, used by the public demonstration. */
export function demoProducts(): DemoProduct[] {
  if (cached) return cached; const d = JSON.parse(readFileSync("db/sample/advisories.json", "utf8")), info = new Map(d.advisories.map((a: any) => [a.cve_id, a]));
  const make = (key: string, name: string, label: string, publisher: string, pkey: RegExp, versions: [string, string][]) => ({ key, name, label, publisher, versions, advisories: d.products.filter((p: any) => pkey.test(p.pkey) && p.source === "cve-cna").map((p: any) => { const a: any = info.get(p.cve_id); return { ...p, title: a.title ?? a.description.slice(0, 130), severity: a.severity, cvss: a.cvss, kev: a.kev, published_at: a.published_at }; }) });
  return (cached = [make("7zip", "7-Zip (x64)", "7-Zip", "Igor Pavlov", /^7zip$/, [["24.08", "Released August 2024"], ["26.01", "Newer"]]), make("winrar", "WinRAR (64-bit)", "WinRAR", "win.rar GmbH", /winrar/, [["6.11", "Released 2022"], ["7.11", "Released 2025"], ["7.20", "Newer"]]), make("chrome", "Google Chrome", "Google Chrome", "Google LLC", /^(google)?chrome$/, [["120.0.6099.199", "January 2024"], ["137.0.7151.41", "May 2025"], ["157.0.8103.60", "Newer"]]), make("notepad", "Notepad++ (64-bit x64)", "Notepad++", "Notepad++ Team", /notepad/, [["8.8.1", "Released 2025"], ["8.9.9", "Newer"]])]);
}
