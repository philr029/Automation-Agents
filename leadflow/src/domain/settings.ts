import { z } from "zod";

/** Every tunable business rule lives here so administrators can change behaviour without a deployment. */
export const emailTemplateSchema = z.object({
  id: z.string(), name: z.string(),
  originalSource: z.string(),
  match: z.object({ from: z.string().optional(), subject: z.string().optional(), body: z.string().optional() }),
  /** field -> regular expression with one capture group, applied to the plain-text body (or subject with prefix "subject:") */
  fields: z.record(z.string(), z.string()),
  website: z.string().optional(),
});
export type EmailTemplate = z.infer<typeof emailTemplateSchema>;

export const settingsSchema = z.object({
  matching: z.object({
    correlationWindowMinutes: z.number().min(1).max(10080).default(240),
    correlationAutoThreshold: z.number().min(0).max(1).default(0.8),
    correlationReviewThreshold: z.number().min(0).max(1).default(0.55),
    crmMatchThreshold: z.number().min(0).max(1).default(0.65),
    crmReviewThreshold: z.number().min(0).max(1).default(0.45),
    crmWindowHoursBefore: z.number().min(0).max(720).default(2),
    crmWindowHoursAfter: z.number().min(1).max(2160).default(96),
    processingGraceMinutes: z.number().min(0).max(10080).default(60),
    taskGraceMinutes: z.number().min(0).max(10080).default(120),
  }).prefault({}),
  crm: z.object({
    /** Logical name of a Dataverse lead column holding the source submission id, if the organisation has one. */
    sourceIdField: z.string().default(""),
    /** Owner ids that mean "nobody has picked this up" (integration user, default queue team…). */
    unassignedOwnerIds: z.array(z.string()).default([]),
    /** department -> owner/team ids permitted to own its leads. Empty = no assignment check. */
    departmentOwners: z.record(z.string(), z.array(z.string())).default({}),
    staleAfterMinutes: z.number().min(5).default(180),
    lookbackDays: z.number().min(1).max(3650).default(120),
  }).prefault({}),
  tasks: z.object({
    allowedCategories: z.array(z.string()).default([]),
    completedNoFollowUpDays: z.number().min(1).default(14),
    inappropriateOwnerIds: z.array(z.string()).default([]),
    /** Wording and due time for proposed follow-up tasks. The most specific matching template wins; a rule's own wording is used when none matches. */
    templates: z.array(z.object({
      id: z.string().min(1).max(40), name: z.string().min(1).max(80), enabled: z.boolean().default(true),
      department: z.string().optional(), category: z.string().optional(),
      subject: z.string().min(1).max(200), description: z.string().max(2000).default("{{description}}"),
      /** Working minutes from the moment the task is created until it is due. */
      dueWorkingMinutes: z.number().min(1).max(100000).default(240),
      priority: z.number().int().min(0).max(2).default(1),
    })).default([]),
  }).prefault({}),
  /** Extra checks administrators can add without code. Built-in format checks always run as well. */
  validation: z.object({
    rules: z.array(z.object({
      id: z.string().min(1).max(40), name: z.string().min(1).max(80), enabled: z.boolean().default(true),
      field: z.enum(["contactName", "email", "phone", "company", "description", "productService", "website", "formName"]),
      check: z.enum(["required", "matches", "not_matches", "min_length", "max_length", "domain_blocked"]),
      /** Pattern, length, or comma-separated domains, depending on the check. */
      value: z.string().max(300).default(""),
      severity: z.enum(["info", "warning", "error"]).default("warning"),
      message: z.string().min(1).max(200), action: z.string().max(200).default(""),
      department: z.string().optional(), originalSource: z.string().optional(),
    })).default([]),
  }).prefault({}),
  /** Who may see which department's enquiries. Keys are Entra app role values assigned to users. */
  access: z.object({
    departmentRoles: z.record(z.string(), z.string()).default({}),
    /** When on, people without a department role (other than administrators, automation administrators and auditors) see no enquiries. */
    requireDepartment: z.boolean().default(false),
  }).prefault({}),
  /** The Lead Assistant answers from application data with built-in logic. Naming an approved model provider here (and switching AI on) lets a model choose which read-only look-ups to run and word the answer; it is never sent contact details. */
  assistant: z.object({ integrationKey: z.string().default("") }).prefault({}),
  enrichment: z.object({
    /** Domain classification only; makes no network call. */
    enabled: z.boolean().default(true),
    /** DNS lookup of the email domain's mail servers. Outbound DNS; says nothing about whether a mailbox exists. */
    mxLookup: z.boolean().default(false),
    /** One HTTPS request to the email domain's website. Off until the organisation approves outbound web checks. */
    websiteCheck: z.boolean().default(false),
  }).prefault({}),
  departments: z.array(z.object({ name: z.string(), keywords: z.array(z.string()) })).default([]),
  automation: z.object({
    killSwitch: z.boolean().default(false),
    /** Second gate for Dynamics writes (the first is the DYNAMICS_WRITE_ENABLED environment variable). */
    writesEnabled: z.boolean().default(false),
  }).prefault({}),
  reports: z.object({
    recipients: z.array(z.string().email()).default([]),
    senderMailbox: z.string().default(""),
    /** Deprecated: read once to carry an existing value over to sendHourLocal. */
    sendHourUtc: z.number().min(0).max(23).optional(),
    /** Hour of the day, in the scheduling time zone, after which the previous day's report is generated. */
    sendHourLocal: z.number().min(0).max(23).default(7),
  }).prefault({}),
  /** All timetables (reports, daily jobs, working hours) are worked out in this IANA zone. */
  scheduling: z.object({ timezone: z.string().default("Europe/London") }).prefault({}),
  sla: z.object({
    enabled: z.boolean().default(true),
    calendar: z.object({
      workDays: z.array(z.number().int().min(0).max(6)).default([1, 2, 3, 4, 5]),
      start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("09:00"),
      end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("17:30"),
      /** Bank holidays and closures, YYYY-MM-DD. Entered by an administrator; nothing is assumed. */
      holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).default([]),
    }).prefault({}),
    /** The most specific matching policy applies; "default" is the fallback. Targets are placeholders until the business agrees them. */
    policies: z.array(z.object({
      id: z.string().min(1).max(40), name: z.string().min(1).max(80),
      department: z.string().optional(), originalSource: z.string().optional(), category: z.string().optional(),
      /** Working (or elapsed) minutes allowed for a Dynamics lead to exist. */
      leadMinutes: z.number().min(1).max(100000),
      /** Minutes allowed for a follow-up task to exist. */
      taskMinutes: z.number().min(1).max(100000),
      graceMinutes: z.number().min(0).max(10000).default(0),
      /** Share of the allowance after which an outstanding milestone is "at risk". */
      atRiskPercent: z.number().min(1).max(99).default(75),
      businessHours: z.boolean().default(true),
      /** Second-level alert this many minutes after a breach if the step is still outstanding. 0 = no escalation. */
      escalateAfterMinutes: z.number().min(0).max(100000).default(0),
    })).default([]),
  }).prefault({}),
  notifications: z.object({
    /** After someone acknowledges an alert, the same condition stays quiet for this long. */
    cooldownMinutes: z.number().min(0).max(43200).default(240),
    email: z.object({ enabled: z.boolean().default(false), minSeverity: z.enum(["warning", "critical"]).default("critical"), recipients: z.array(z.string().email()).default([]) }).prefault({}),
    /** Extra people emailed when an SLA breach is escalated (department managers). */
    escalationRecipients: z.array(z.string().email()).default([]),
    /** Teams delivery through a Workflows webhook held in the Integration Centre (kind "Teams workflow webhook"). */
    teams: z.object({ enabled: z.boolean().default(false), integrationKey: z.string().default(""), minSeverity: z.enum(["warning", "critical"]).default("critical") }).prefault({}),
  }).prefault({}),
  /** Owner recommendations only. LeadFlow never changes ownership in Dynamics. */
  allocation: z.object({
    rules: z.array(z.object({
      id: z.string().min(1).max(40), name: z.string().min(1).max(80), enabled: z.boolean().default(true),
      department: z.string().optional(), originalSource: z.string().optional(), keywords: z.array(z.string()).default([]),
      ownerIds: z.array(z.string()).min(1), strategy: z.enum(["round_robin", "least_open_leads"]).default("round_robin"),
      /** Owners holding this many open leads or more are skipped. 0 = no limit. */
      maxOpenLeads: z.number().int().min(0).max(100000).default(0),
    })).default([]),
    fallbackOwnerId: z.string().default(""),
    /** People who should not be suggested for now (leave, sickness). `until` is YYYY-MM-DD inclusive; blank = until removed. */
    unavailable: z.array(z.object({ ownerId: z.string().min(1), until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), note: z.string().max(120).optional() })).default([]),
  }).prefault({}),
  approvals: z.object({
    /** Proposals nobody has decided are set aside after this many days. */
    expireAfterDays: z.number().min(1).max(365).default(14),
    /** Most items one bulk decision may cover. */
    bulkLimit: z.number().min(1).max(100).default(20),
  }).prefault({}),
  retention: z.object({
    enquiryDays: z.number().min(30).default(730),
    eventPayloadDays: z.number().min(7).default(180),
    crmSnapshotDays: z.number().min(1).default(30),
    /** Audit entries older than this are removed and the chain re-anchored. 0 = keep everything (the default until a period is decided). */
    auditDays: z.number().min(0).max(36500).default(0),
  }).prefault({}),
  metrics: z.object({
    /** Baseline: minutes a person would spend checking one enquiry against Dynamics by hand. An assumption, shown wherever it is used. */
    minutesSavedPerEnquiry: z.number().min(0).default(6),
    /** Minutes a reviewer spends per approval decision in LeadFlow; subtracted to give net time saved. */
    minutesPerReview: z.number().min(0).default(1),
  }).prefault({}),
  reliability: z.object({
    /** Consecutive failures after which scheduled polling of a source pauses. */
    circuitFailures: z.number().int().min(2).max(50).default(3),
    circuitBaseMinutes: z.number().min(1).max(1440).default(5),
    circuitMaxMinutes: z.number().min(1).max(1440).default(60),
  }).prefault({}),
  ai: z.object({ enabled: z.boolean().default(false), useForEmailExtraction: z.boolean().default(true), useForClassification: z.boolean().default(true) }).prefault({}),
  emailTemplates: z.array(emailTemplateSchema).default([]),
});
export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_EMAIL_TEMPLATES: EmailTemplate[] = [
  {
    id: "cf7-default", name: "Contact Form 7 notification (default mail template)", originalSource: "wordpress_form",
    match: { body: "This (e-mail|email|is a notification that a contact form) " },
    fields: { name: "^From:\\s*(.+?)\\s*<", email: "^From:.*<([^>\\s]+)>", phone: "^(?:Phone|Telephone|Tel):\\s*(.+)$", company: "^Company:\\s*(.+)$", formName: "subject:^(?:\\[[^\\]]+\\]\\s*)?(.+)$", description: "Message Body:\\s*([\\s\\S]+?)(?:\\n-- ?\\n|$)", website: "(https?://[^\\s/)]+)[^\\s]*\\)?\\s*$" },
  },
  {
    id: "leadpages-notification", name: "Leadpages lead notification", originalSource: "leadpages",
    match: { from: "leadpages" },
    fields: { name: "^(?:Name|Full Name|First Name):\\s*(.+)$", email: "^Email(?: Address)?:\\s*(\\S+@\\S+)", phone: "^(?:Phone|Telephone)(?: Number)?:\\s*(.+)$", company: "^Company:\\s*(.+)$", description: "^(?:Message|Enquiry|Comments?):\\s*([\\s\\S]+?)(?:\\n\\S[^\\n:]{0,30}:|$)", formName: "^(?:Page|Landing Page):\\s*(.+)$" },
  },
  {
    id: "freshdesk-notification", name: "Freshdesk new-ticket notification", originalSource: "freshdesk",
    match: { subject: "\\[#\\d+\\]|Ticket\\s*#\\d+" },
    fields: { freshdeskTicketId: "subject:#(\\d+)", name: "^(?:Requester|From):\\s*(.+?)(?:\\s*<|$)", email: "^(?:Requester|From):.*?<?([^\\s<>]+@[^\\s<>]+)>?", description: "^(?:Description|Message):\\s*([\\s\\S]+)$" },
  },
];

export const DEFAULT_SLA_POLICY = { id: "default", name: "Default", leadMinutes: 120, taskMinutes: 240, graceMinutes: 0, atRiskPercent: 75, businessHours: true, escalateAfterMinutes: 0 } as const;

export function parseSettings(raw: unknown): Settings {
  const legacy = (raw as { reports?: { sendHourUtc?: number; sendHourLocal?: number } } | null)?.reports;
  const s = settingsSchema.parse(raw ?? {});
  if (legacy?.sendHourUtc != null && legacy.sendHourLocal == null) s.reports.sendHourLocal = legacy.sendHourUtc;
  delete s.reports.sendHourUtc;
  if (!s.sla.policies.some((p) => p.id === "default")) s.sla.policies.push({ ...DEFAULT_SLA_POLICY });
  if (!s.emailTemplates.length) s.emailTemplates = DEFAULT_EMAIL_TEMPLATES;
  return s;
}
