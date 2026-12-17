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
    })).default([]),
  }).prefault({}),
  notifications: z.object({
    /** After someone acknowledges an alert, the same condition stays quiet for this long. */
    cooldownMinutes: z.number().min(0).max(43200).default(240),
    email: z.object({ enabled: z.boolean().default(false), minSeverity: z.enum(["warning", "critical"]).default("critical"), recipients: z.array(z.string().email()).default([]) }).prefault({}),
  }).prefault({}),
  /** Owner recommendations only. LeadFlow never changes ownership in Dynamics. */
  allocation: z.object({
    rules: z.array(z.object({
      id: z.string().min(1).max(40), name: z.string().min(1).max(80), enabled: z.boolean().default(true),
      department: z.string().optional(), originalSource: z.string().optional(), keywords: z.array(z.string()).default([]),
      ownerIds: z.array(z.string()).min(1), strategy: z.enum(["round_robin", "least_open_leads"]).default("round_robin"),
    })).default([]),
    fallbackOwnerId: z.string().default(""),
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
  }).prefault({}),
  metrics: z.object({
    /** Baseline: minutes a person would spend checking one enquiry against Dynamics by hand. An assumption, shown wherever it is used. */
    minutesSavedPerEnquiry: z.number().min(0).default(6),
    /** Minutes a reviewer spends per approval decision in LeadFlow; subtracted to give net time saved. */
    minutesPerReview: z.number().min(0).default(1),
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

export const DEFAULT_SLA_POLICY = { id: "default", name: "Default", leadMinutes: 120, taskMinutes: 240, graceMinutes: 0, atRiskPercent: 75, businessHours: true } as const;

export function parseSettings(raw: unknown): Settings {
  const legacy = (raw as { reports?: { sendHourUtc?: number; sendHourLocal?: number } } | null)?.reports;
  const s = settingsSchema.parse(raw ?? {});
  if (legacy?.sendHourUtc != null && legacy.sendHourLocal == null) s.reports.sendHourLocal = legacy.sendHourUtc;
  delete s.reports.sendHourUtc;
  if (!s.sla.policies.some((p) => p.id === "default")) s.sla.policies.push({ ...DEFAULT_SLA_POLICY });
  if (!s.emailTemplates.length) s.emailTemplates = DEFAULT_EMAIL_TEMPLATES;
  return s;
}
