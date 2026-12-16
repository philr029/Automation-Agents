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
    sendHourUtc: z.number().min(0).max(23).default(7),
  }).prefault({}),
  retention: z.object({
    enquiryDays: z.number().min(30).default(730),
    eventPayloadDays: z.number().min(7).default(180),
    crmSnapshotDays: z.number().min(1).default(30),
  }).prefault({}),
  metrics: z.object({ minutesSavedPerEnquiry: z.number().min(0).default(6) }).prefault({}),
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

export function parseSettings(raw: unknown): Settings {
  const s = settingsSchema.parse(raw ?? {});
  if (!s.emailTemplates.length) s.emailTemplates = DEFAULT_EMAIL_TEMPLATES;
  return s;
}
