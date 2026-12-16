/** Seeds a clearly-labelled MOCK deployment: mock sources, example rules and settings. Never runs in production. */
import { sql } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { parseSettings } from "@/domain/settings";
import { env } from "@/lib/env";
import { audit, saveSettings } from "@/lib/store";
import { MAIN_SITE, OWNERS, TRADE_SITE } from "./scenarios";

export async function seedMock(db: Db, base = new Date()): Promise<boolean> {
  if (env.isProd) throw new Error("Mock data cannot be seeded when LEADFLOW_ENV=production");
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(schema.sources);
  if (n > 0) return false;
  const mockBase = base.toISOString();
  const src = (key: string, name: string, kind: string, config: Record<string, unknown> = {}, extra: Partial<typeof schema.sources.$inferInsert> = {}) =>
    ({ key, name: `${name} (mock)`, kind, mode: "mock", config: { mockBase, ...config }, ...extra });
  await db.insert(schema.sources).values([
    src("dynamics", "Dynamics 365", "dataverse", { environmentUrl: "https://northfield-example.crm11.dynamics.com" }),
    src("m365-enquiries", "Enquiries shared mailbox", "graph_mail", { mailbox: "enquiries@northfield-example.co.uk", folders: "inbox" }, { pollMinutes: 5 }),
    src("wp-main", "Main website — Flamingo / CF7", "wordpress", { site: MAIN_SITE, expectsEmailNotification: "true" }, { pollMinutes: 10 }),
    src("wp-trade", "Trade website — Flamingo / CF7", "wordpress", { site: TRADE_SITE, expectsEmailNotification: "true", mockFailure: "auth_expired" }, { pollMinutes: 10 }),
    src("freshdesk", "Freshdesk", "freshdesk", { domain: "northfield-example.freshdesk.com" }),
    src("leadpages", "Leadpages", "leadpages", {}, { pollMinutes: 10 }),
    src("partner-referrals", "Referral partner webhook", "webhook", { originalSource: "referral_partner" }, { pollMinutes: 30 }),
    { key: "csv-import", name: "CSV import", kind: "csv", mode: "live", config: { originalSource: "csv" }, pollMinutes: 1440 },
  ]);
  await saveSettings(db, parseSettings({
    crm: { unassignedOwnerIds: [OWNERS.integration], departmentOwners: { Commercial: [OWNERS.sarah, OWNERS.commercialTeam] } },
    departments: [{ name: "Commercial", keywords: ["commercial flooring", "commercial-flooring"] }, { name: "Residential", keywords: ["home flooring", "home-flooring"] }],
    tasks: { allowedCategories: [] },
    reports: { recipients: ["sales-managers@northfield-example.co.uk"], senderMailbox: "" },
    automation: { writesEnabled: false, killSwitch: false },
  }), "system:seed");
  await db.insert(schema.automationRules).values([
    { name: "Recommend lead creation", description: "When no Dynamics lead records a sales enquiry, propose creating one.", trigger: "missing_dynamics_record", action: "create_lead", params: { subject: "{{form}} enquiry ({{ref}})" }, dryRun: false, requiresApproval: true, sortOrder: 10 },
    { name: "Recommend follow-up task", description: "When a lead or existing customer has no follow-up task, propose one due in 24 hours.", trigger: "missing_dynamics_task", action: "create_task", params: { subject: "Follow up enquiry {{ref}} — {{contactName}}", description: "{{description}}", dueInHours: 24, priority: 1, category: "Sales follow-up" }, dryRun: false, requiresApproval: true, sortOrder: 20 },
    { name: "Recommend owner for unassigned lead", trigger: "unassigned_lead", action: "assign_owner", params: {}, dryRun: false, requiresApproval: true, sortOrder: 30 },
    { name: "Recommend reassignment", trigger: "incorrect_assignment", action: "assign_owner", params: {}, dryRun: false, requiresApproval: true, sortOrder: 40 },
    { name: "Escalate overdue follow-up", description: "Dry run: logs who would be notified.", trigger: "overdue_follow_up", action: "escalate", params: { subject: "Overdue follow-up: {{ref}} {{contactName}}" }, dryRun: true, requiresApproval: true, sortOrder: 50 },
  ]);
  await audit(db, "system:seed", "mock.seeded", null, { note: "Synthetic sources and data only" });
  await (await import("@/modules/seed")).ensureSuite(db, { sandbox: true });
  return true;
}
