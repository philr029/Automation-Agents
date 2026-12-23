export interface SnapshotRow { id: string; label: string; origin: "synthetic" | "import"; is_demo: boolean; created_at: string; findings: number }
export interface TenantFinding { id: string; title: string; severity: string; description: string; affected: string[]; affected_total: number; recommendation: string; source_reports: string[] }
export interface Snapshot { id: string; label: string; origin: "synthetic" | "import"; is_demo: boolean; created_at: string; data: { synthetic: boolean; generated_at: string; summary: Record<string, any>; findings: TenantFinding[]; missing_reports: string[]; warnings: string[] } }
export const REPORTS: Record<string, string> = { users: "Users", guests: "Guests", mfa_registration: "MFA registration", role_assignments: "Role assignments", licences: "Licences", devices: "Devices", secure_score: "Secure Score", conditional_access: "Conditional Access", sign_in_logs: "Sign-in logs", directory_audits: "Directory audit" };
export const reportName = (k: string) => REPORTS[k] ?? k;
export const originLabel = (s: { origin: string }) => (s.origin === "synthetic" ? "Synthetic data" : "Imported from files");
export const shortLabel = (s: { label: string; origin: string }) => (s.origin === "synthetic" ? "Synthetic tenant" : s.label);
/** A figure whose report was missing is null. It is never shown as zero. */
export const known = (v: number | null | undefined, unit = "") => (v == null ? <span className="text-label font-normal tracking-normal text-ink-3">Not measured</span> : `${v.toLocaleString("en-GB")}${unit}`);
