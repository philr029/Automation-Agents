export const orgRoles = { org_admin: "Organisation administrator", compliance_manager: "Compliance manager", internal_auditor: "Internal auditor", department_manager: "Department manager", employee: "Employee", reviewer: "Read-only reviewer", consultant: "Consultant" } as const;
export type OrgRole = keyof typeof orgRoles;
export const managers: OrgRole[] = ["org_admin", "compliance_manager", "consultant"];
export const contributors: OrgRole[] = [...managers, "department_manager", "internal_auditor"];
export const auditors: OrgRole[] = [...managers, "internal_auditor"];
export const staff: OrgRole[] = [...contributors, "reviewer"];
