export type OrgRole = "org_admin" | "technician" | "auditor";
export type ProviderRole = "msp_admin" | "msp_technician" | "msp_auditor";
export const roleLabel: Record<OrgRole | ProviderRole, string> = { org_admin: "Organisation administrator", technician: "IT technician", auditor: "Read-only auditor", msp_admin: "Provider administrator", msp_technician: "Provider technician", msp_auditor: "Provider auditor" };
export const canEdit = (r: OrgRole) => r !== "auditor";
export const providerToOrg = (r: ProviderRole): OrgRole => (r === "msp_admin" ? "org_admin" : r === "msp_technician" ? "technician" : "auditor");
