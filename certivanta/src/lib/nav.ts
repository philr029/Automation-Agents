import type { OrgRole } from "./roles";
export type NavItem = { href: string; label: string; icon: string; hide?: OrgRole[] };
const e: OrgRole[] = ["employee"];
export const appNav: { title: string; items: NavItem[] }[] = [
  { title: "", items: [{ href: "/app", label: "Overview", icon: "gauge" }] },
  { title: "Prepare", items: [{ href: "/app/frameworks", label: "Frameworks", icon: "layers", hide: e }, { href: "/app/assessments", label: "Assessments", icon: "clipboard", hide: e }, { href: "/app/audits", label: "Audits", icon: "search", hide: e }, { href: "/app/controls", label: "Controls", icon: "sliders", hide: e }, { href: "/app/evidence", label: "Evidence", icon: "file", hide: e }] },
  { title: "Manage", items: [{ href: "/app/risks", label: "Risks", icon: "alert", hide: e }, { href: "/app/actions", label: "Actions", icon: "check", hide: e }, { href: "/app/policies", label: "Policies", icon: "book" }, { href: "/app/assets", label: "Assets", icon: "laptop", hide: e }, { href: "/app/suppliers", label: "Suppliers", icon: "truck", hide: e }, { href: "/app/incidents", label: "Incidents", icon: "siren" }, { href: "/app/ai-use-cases", label: "AI use cases", icon: "sparkles", hide: e }] },
  { title: "Learn and report", items: [{ href: "/app/training", label: "Training", icon: "cap" }, { href: "/app/reports", label: "Reports", icon: "chart", hide: e }, { href: "/app/assistant", label: "AI assistant", icon: "message" }, { href: "/app/calendar", label: "Calendar", icon: "calendar", hide: e }] },
  { title: "Workspace", items: [{ href: "/app/integrations", label: "Integrations", icon: "plug", hide: ["employee", "reviewer", "department_manager", "internal_auditor"] }, { href: "/app/settings", label: "Settings", icon: "settings", hide: e }, { href: "/app/support", label: "Support", icon: "life" }] },
];
export const adminNav: { title: string; admin?: boolean; items: NavItem[] }[] = [
  { title: "", items: [{ href: "/admin", label: "Overview", icon: "gauge" }] },
  { title: "Sales", items: [{ href: "/admin/leads", label: "Leads", icon: "users" }, { href: "/admin/pipeline", label: "Pipeline", icon: "layers" }, { href: "/admin/bookings", label: "Bookings", icon: "calendar" }, { href: "/admin/proposals", label: "Proposals and quotes", icon: "file" }, { href: "/admin/contracts", label: "Contracts", icon: "book" }] },
  { title: "Delivery", items: [{ href: "/admin/clients", label: "Clients", icon: "truck" }, { href: "/admin/projects", label: "Projects", icon: "clipboard" }, { href: "/admin/schedule", label: "Consultant schedule", icon: "calendar" }, { href: "/admin/tickets", label: "Helpdesk", icon: "life" }, { href: "/admin/mappings", label: "Mapping review", icon: "check" }] },
  { title: "Money", admin: true, items: [{ href: "/admin/finance", label: "Revenue and profit", icon: "chart" }, { href: "/admin/invoices", label: "Invoices", icon: "file" }, { href: "/admin/subscriptions", label: "Subscriptions", icon: "layers" }, { href: "/admin/expenses", label: "Expenses", icon: "sliders" }] },
  { title: "Product", items: [{ href: "/admin/courses", label: "Courses", icon: "cap" }, { href: "/admin/status", label: "Service status", icon: "siren" }] },
  { title: "Setup", admin: true, items: [{ href: "/admin/content", label: "Website content", icon: "book" }, { href: "/admin/analytics", label: "Website analytics", icon: "chart" }, { href: "/admin/pricing", label: "Prices and settings", icon: "settings" }, { href: "/admin/outbox", label: "Email outbox", icon: "message" }] },
];
