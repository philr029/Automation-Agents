export interface Metric { key: string; label: string; options: [value: string, label: string, help: string][] }
const loss = (what: string): Metric["options"] => [["H", "High", `Total loss of ${what}, or loss with a direct, serious effect`], ["L", "Low", `Some loss of ${what}, with limits on what or how much`], ["N", "None", `No loss of ${what}`]];
/** CVSS v3.1 base metrics. The API works out the score; this only builds the vector. */
export const METRICS: Metric[] = [
  { key: "AV", label: "Attack vector", options: [["N", "Network", "Reachable across the internet or routed networks"], ["A", "Adjacent", "Only from the same local or logical network"], ["L", "Local", "Needs local access, or a person to open something"], ["P", "Physical", "Needs to touch the device"]] },
  { key: "AC", label: "Attack complexity", options: [["L", "Low", "Works repeatedly, with no special conditions"], ["H", "High", "Depends on conditions outside the attacker’s control"]] },
  { key: "PR", label: "Privileges required", options: [["N", "None", "No account needed"], ["L", "Low", "An ordinary user account"], ["H", "High", "Administrative control"]] },
  { key: "UI", label: "User interaction", options: [["N", "None", "Nobody else has to do anything"], ["R", "Required", "Another person must take an action"]] },
  { key: "S", label: "Scope", options: [["U", "Unchanged", "Affects only what the vulnerable component controls"], ["C", "Changed", "Affects resources beyond the vulnerable component"]] },
  { key: "C", label: "Confidentiality", options: loss("confidentiality") }, { key: "I", label: "Integrity", options: loss("integrity") }, { key: "A", label: "Availability", options: loss("availability") },
];
export type Choice = Record<string, string>;
export const vectorOf = (c: Choice) => (METRICS.every((m) => c[m.key]) ? `CVSS:3.1/${METRICS.map((m) => `${m.key}:${c[m.key]}`).join("/")}` : null);
/** Reads a pasted v3.0 or v3.1 vector. `extra` lists temporal or environmental metrics, which the base score ignores. */
export function readVector(v: string): { choice: Choice; extra: string[] } | null {
  const [prefix, ...parts] = v.trim().toUpperCase().split("/"); if (prefix !== "CVSS:3.1" && prefix !== "CVSS:3.0") return null;
  const choice: Choice = {}, extra: string[] = [];
  for (const p of parts) { const [k, x] = p.split(":"); const m = METRICS.find((y) => y.key === k); if (!m) { if (p) extra.push(p); } else if (choice[k] || !m.options.some(([o]) => o === x)) return null; else choice[k] = x; }
  return vectorOf(choice) ? { choice, extra } : null;
}
