/** Shared domain vocabulary. No I/O in this file. */

export const ENQUIRY_STATUSES = {
  successfully_reconciled: { label: "Successfully reconciled", tone: "ok" },
  missing_dynamics_record: { label: "Missing Dynamics record", tone: "bad" },
  missing_dynamics_task: { label: "Missing Dynamics task", tone: "bad" },
  unassigned_lead: { label: "Unassigned lead", tone: "warn" },
  duplicate_notification: { label: "Duplicate notification", tone: "muted" },
  potential_duplicate_lead: { label: "Potential duplicate lead", tone: "warn" },
  incomplete_information: { label: "Incomplete information", tone: "warn" },
  incorrect_field_mapping: { label: "Incorrect field mapping", tone: "warn" },
  incorrect_assignment: { label: "Incorrect assignment", tone: "warn" },
  overdue_follow_up: { label: "Overdue follow-up", tone: "bad" },
  existing_customer_enquiry: { label: "Existing customer enquiry", tone: "info" },
  not_a_sales_lead: { label: "Not a sales lead", tone: "muted" },
  awaiting_processing: { label: "Awaiting processing", tone: "info" },
  requires_manual_review: { label: "Requires manual review", tone: "warn" },
  synchronisation_failure: { label: "Synchronisation failure", tone: "bad" },
  source_unavailable: { label: "Source unavailable", tone: "bad" },
} as const;
export type EnquiryStatus = keyof typeof ENQUIRY_STATUSES;
export const STATUS_KEYS = Object.keys(ENQUIRY_STATUSES) as EnquiryStatus[];

/** Statuses that represent an exception a person should look at. */
export const EXCEPTION_STATUSES: EnquiryStatus[] = [
  "missing_dynamics_record", "missing_dynamics_task", "unassigned_lead", "potential_duplicate_lead",
  "incomplete_information", "incorrect_field_mapping", "incorrect_assignment", "overdue_follow_up",
  "requires_manual_review", "synchronisation_failure", "source_unavailable",
];

export const CATEGORIES = {
  new_sales_enquiry: "New sales enquiry",
  existing_customer_enquiry: "Existing customer enquiry",
  support_request: "Support request",
  complaint: "Complaint",
  administrative_request: "Administrative request",
  potential_duplicate: "Potential duplicate",
  spam: "Spam",
  requires_manual_review: "Requires manual review",
} as const;
export type Category = keyof typeof CATEGORIES;
export const NON_SALES_CATEGORIES: Category[] = ["support_request", "complaint", "administrative_request", "spam"];

/** Where the enquiry was first made (not how we learned about it). */
export const ORIGINAL_SOURCES = {
  leadpages: "Leadpages",
  wordpress_form: "WordPress form",
  freshdesk: "Freshdesk",
  email: "Direct email",
  referral_partner: "Referral partner",
  campaign: "Marketing campaign",
  webhook: "Custom webhook",
  csv: "CSV import",
  unknown: "Unknown",
} as const;
export type OriginalSource = keyof typeof ORIGINAL_SOURCES;
/** Higher wins when several events of one enquiry disagree on the origin. */
export const ORIGIN_PRIORITY: Record<OriginalSource, number> = {
  leadpages: 9, wordpress_form: 9, webhook: 7, referral_partner: 6, campaign: 6, freshdesk: 5, csv: 4, email: 2, unknown: 0,
};

/** How LeadFlow received the event. */
export const SOURCE_KINDS = {
  graph_mail: "Microsoft 365 mailbox",
  dataverse: "Dynamics 365 (Dataverse)",
  freshdesk: "Freshdesk",
  leadpages: "Leadpages",
  wordpress: "WordPress / Flamingo / Contact Form 7",
  webhook: "Custom webhook",
  rest_api: "Custom REST API (polled)",
  csv: "CSV import",
} as const;
export type SourceKind = keyof typeof SOURCE_KINDS;

export type Contact = { name?: string; email?: string; phone?: string; company?: string };

/** One record as delivered by a connector, normalised to the common shape. */
export type NormalisedEvent = {
  sourceRecordId: string;
  originalSource: OriginalSource;
  ingestionChannel: string; // e.g. flamingo, cf7_webhook, graph_mail, freshdesk_api
  occurredAt: Date;
  website?: string;
  formName?: string;
  contact: Contact;
  description?: string;
  productService?: string;
  campaign?: Record<string, string>; // utm_* and campaign name
  consent?: Record<string, unknown>;
  link?: string; // deep link back to the original record
  /** Identifiers that tie this event to records in other systems. Exact-match keys. */
  refs?: Record<string, string>;
  category?: Category;
  categoryConfidence?: number;
  categoryReasons?: string[];
  extraction?: { method: "structured" | "template" | "heuristic" | "ai"; confidence: number; template?: string };
  /** Source-specific facts worth keeping (status, priority, agent, mail outcome…). Never credentials. */
  meta?: Record<string, unknown>;
  /** Fields that were inferred or enriched rather than supplied by the source. */
  inferred?: string[];
};

export type CrmLead = {
  id: string; fullName?: string; email?: string; phone?: string; mobile?: string; company?: string;
  subject?: string; description?: string; createdOn: string; modifiedOn?: string;
  ownerId?: string; ownerType?: "systemuser" | "team"; state: "open" | "qualified" | "disqualified";
  sourceRef?: string; parentContactId?: string; parentAccountId?: string; leadSource?: string;
};
export type CrmContact = { id: string; fullName?: string; email?: string; phone?: string; accountId?: string; createdOn?: string };
export type CrmAccount = { id: string; name?: string; email?: string; phone?: string; createdOn?: string };
export type CrmTask = {
  id: string; subject?: string; description?: string; regardingId?: string; regardingType?: string;
  ownerId?: string; scheduledEnd?: string; state: "open" | "completed" | "canceled"; priority?: number;
  category?: string; createdOn: string; completedOn?: string;
};
export type CrmOwner = { id: string; name: string; type: "systemuser" | "team"; disabled?: boolean; businessUnit?: string };
export type CrmEntity = "lead" | "contact" | "account" | "task" | "owner";

export type Evidence = { label: string; detail: string; ref?: string };
export type Recommendation = { action: ActionType | "none" | "review"; summary: string; params?: Record<string, unknown> };

export const ACTION_TYPES = {
  create_lead: "Create Dynamics lead",
  create_task: "Create Dynamics task",
  assign_owner: "Recommend owner assignment",
  merge_enquiries: "Group as one enquiry",
  notify: "Send internal notification",
  escalate: "Escalate overdue enquiry",
  workflow_approval: "Workflow approval checkpoint",
} as const;
export type ActionType = keyof typeof ACTION_TYPES;
/** Actions that write to Dynamics and therefore sit behind every write gate. */
export const CRM_WRITE_ACTIONS: ActionType[] = ["create_lead", "create_task"];

/** Application roles. Each maps to an Entra app role (see APP_ROLE_MAP in src/lib/session.ts). */
export const ROLES = ["admin", "automation_admin", "manager", "reviewer", "auditor", "viewer"] as const;
export const ROLE_LABELS: Record<(typeof ROLES)[number], string> = {
  admin: "System administrator", automation_admin: "Automation administrator", manager: "Department manager",
  reviewer: "Lead processing user", auditor: "Auditor", viewer: "Read-only management user",
};
export type Role = (typeof ROLES)[number];
/** `departments`: when present and non-empty the user only sees enquiries of those departments. `sid` is the server-side session row. */
export type SessionUser = { id: string; name: string; email: string; roles: Role[]; departments?: string[]; sid?: string };

/** One validation result. Built-in checks have no ruleId; configurable rules carry the rest. */
export type ValidationFinding = {
  field: string; ok: boolean; message: string;
  ruleId?: string; severity?: "info" | "warning" | "error"; fields?: string[]; evidence?: string; action?: string; detectedAt?: string; resolvedAt?: string;
};

export type Enrichment = {
  at: string; domain?: string; domainType?: "free_mail" | "disposable" | "business" | "none";
  mx?: { checked: boolean; found?: boolean; error?: string };
  website?: { checked: boolean; reachable?: boolean; status?: number; title?: string; finalHost?: string; error?: string };
  suggestions: { field: string; value: string; basis: string }[];
  notes: string[];
};
