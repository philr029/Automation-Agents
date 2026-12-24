export const fmtDate = (v: any) => (v ? new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" }) : "Not set");
export const fmtTime = (v: any) => (v ? new Date(v).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }) : "Never");
export const ago = (v: any, now = Date.now()) => { if (!v) return "Never"; const m = Math.max(0, Math.round((now - +new Date(v)) / 60000)); return m < 1 ? "Just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
export const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const platformName: Record<string, string> = { windows: "Windows", macos: "macOS", linux: "Linux" };
export const findingStatus: Record<string, string> = { open: "Open", in_progress: "In progress", accepted: "Risk accepted", false_positive: "Not applicable", resolved: "Resolved" };
export const tomorrow = () => new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
/** "7-Zip 24.08 (x64)" with version 24.08 becomes "7-Zip", so one product is one row and its version is not repeated. */
export const productName = (name: string, version: string) => { const n = (/\d/.test(version) ? name.split(version).join(" ") : name).replace(/\((x64|x86|arm64|64-bit|32-bit)[^)]*\)/gi, " ").replace(/\s+/g, " ").replace(/[\s,-]+$/, "").trim(); return n || name; };
/** Some systems put the version in the name, so it is not said twice. */
export const osLabel = (name: string | null, build: string | null) => !name ? "System not reported" : !build || name.includes(build) ? name : `${name} ${build}`;
