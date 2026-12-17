import { pgTable, text, integer, boolean, timestamp, jsonb, real, serial, uniqueIndex, index, primaryKey } from "drizzle-orm/pg-core";
import type { Evidence, Recommendation, NormalisedEvent } from "@/domain/types";
import type { WorkflowDefinition } from "@/modules/workflows/types";
import type { SlaResult } from "@/engine/sla";
import type { Enrichment, ValidationFinding } from "@/domain/types";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());

export const sources = pgTable("sources", {
  id: id(),
  key: text("key").notNull().unique(), // url-safe, used in webhook paths
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  mode: text("mode").notNull().default("mock"), // live | mock
  enabled: boolean("enabled").notNull().default(true),
  department: text("department"),
  config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
  secretsEnc: text("secrets_enc"), // AES-256-GCM envelope; never returned to the browser
  pollMinutes: integer("poll_minutes").notNull().default(15),
  // health / checkpoint state
  status: text("status").notNull().default("unknown"), // healthy | degraded | failed | unknown | disabled
  authStatus: text("auth_status").notNull().default("unknown"), // ok | failed | unknown
  lastAttemptAt: ts("last_attempt_at"),
  lastSuccessAt: ts("last_success_at"),
  lastRecordAt: ts("last_record_at"),
  lastError: text("last_error"),
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  checkpoint: jsonb("checkpoint").$type<Record<string, unknown>>(),
  throttledUntil: ts("throttled_until"),
  throttleCount: integer("throttle_count").notNull().default(0),
  /** Circuit breaker: scheduled polling is paused until this time after repeated failures. */
  circuitOpenUntil: ts("circuit_open_until"),
  lastLatencyMs: integer("last_latency_ms"),
  recordsRetrieved: integer("records_retrieved").notNull().default(0),
  recordsProcessed: integer("records_processed").notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const syncRuns = pgTable("sync_runs", {
  id: id(),
  sourceId: text("source_id").notNull(),
  startedAt: ts("started_at").notNull(),
  finishedAt: ts("finished_at"),
  status: text("status").notNull(), // success | failed | throttled
  trigger: text("trigger").notNull().default("schedule"),
  retrieved: integer("retrieved").notNull().default(0),
  created: integer("created").notNull().default(0),
  duplicates: integer("duplicates").notNull().default(0),
  error: text("error"),
}, (t) => [index("sync_runs_source").on(t.sourceId, t.startedAt)]);

export const enquiries = pgTable("enquiries", {
  id: id(),
  ref: serial("ref"),
  originalSource: text("original_source").notNull(),
  ingestionChannel: text("ingestion_channel").notNull(),
  website: text("website"),
  formName: text("form_name"),
  contactName: text("contact_name"),
  email: text("email"),
  emailNorm: text("email_norm"),
  phone: text("phone"),
  phoneNorm: text("phone_norm"),
  company: text("company"),
  description: text("description"),
  productService: text("product_service"),
  department: text("department"),
  submittedAt: ts("submitted_at").notNull(),
  ingestedAt: ts("ingested_at").notNull().defaultNow(),
  campaign: jsonb("campaign").$type<Record<string, string>>(),
  consent: jsonb("consent").$type<Record<string, unknown>>(),
  category: text("category").notNull().default("new_sales_enquiry"),
  categoryConfidence: real("category_confidence"),
  status: text("status").notNull().default("awaiting_processing"),
  explanation: text("explanation").notNull().default("Received; not yet reconciled."),
  evidence: jsonb("evidence").$type<Evidence[]>().notNull().default([]),
  flags: jsonb("flags").$type<string[]>().notNull().default([]),
  validation: jsonb("validation").$type<ValidationFinding[]>().notNull().default([]),
  /** Unverified facts looked up about the enquiry (see src/engine/enrichment.ts). Never copied into the fields above. */
  enrichment: jsonb("enrichment").$type<Enrichment>(),
  matchConfidence: real("match_confidence"),
  dynamicsLeadId: text("dynamics_lead_id"),
  dynamicsContactId: text("dynamics_contact_id"),
  dynamicsAccountId: text("dynamics_account_id"),
  dynamicsTaskIds: jsonb("dynamics_task_ids").$type<string[]>().notNull().default([]),
  assignedOwner: text("assigned_owner"),
  recommendation: jsonb("recommendation").$type<Recommendation>(),
  /** Qualification score 0–100 with the reasons behind it (set by the lead.qualify workflow step). */
  score: integer("score"),
  scoreReasons: jsonb("score_reasons").$type<string[]>(),
  /** field -> source event id that supplied it; lets the UI separate original from inferred data */
  provenance: jsonb("provenance").$type<Record<string, string>>().notNull().default({}),
  inferred: jsonb("inferred").$type<string[]>().notNull().default([]),
  lastReconciledAt: ts("last_reconciled_at"),
  firstReconciledOkAt: ts("first_reconciled_ok_at"),
  /** First time reconciliation reported this enquiry as missing from Dynamics; with firstReconciledOkAt it identifies recovered enquiries. */
  everMissingAt: ts("ever_missing_at"),
  /** Latest SLA evaluation (see src/engine/sla.ts). */
  sla: jsonb("sla").$type<SlaResult>(),
  resolvedAt: ts("resolved_at"),
  resolvedBy: text("resolved_by"),
  resolution: text("resolution"),
}, (t) => [
  index("enq_status").on(t.status), index("enq_submitted").on(t.submittedAt),
  index("enq_email").on(t.emailNorm), index("enq_phone").on(t.phoneNorm),
]);

export const sourceEvents = pgTable("source_events", {
  id: id(),
  sourceId: text("source_id").notNull(),
  sourceRecordId: text("source_record_id").notNull(),
  enquiryId: text("enquiry_id"),
  role: text("role").notNull().default("primary"), // primary | duplicate_notification
  originalSource: text("original_source").notNull(),
  ingestionChannel: text("ingestion_channel").notNull(),
  occurredAt: ts("occurred_at").notNull(),
  ingestedAt: ts("ingested_at").notNull().defaultNow(),
  emailNorm: text("email_norm"),
  phoneNorm: text("phone_norm"),
  data: jsonb("data").$type<Omit<NormalisedEvent, "occurredAt"> & { occurredAt: string }>().notNull(),
  correlation: jsonb("correlation").$type<{ confidence: number; reasons: string[]; candidateEnquiryId?: string }>(),
  link: text("link"),
}, (t) => [
  uniqueIndex("event_dedupe").on(t.sourceId, t.sourceRecordId),
  index("event_enquiry").on(t.enquiryId), index("event_email").on(t.emailNorm), index("event_time").on(t.occurredAt),
]);

/** Exact-match identifiers shared between systems (ticket ids, submission hashes, message ids). */
export const eventRefs = pgTable("event_refs", {
  eventId: text("event_id").notNull(),
  enquiryId: text("enquiry_id").notNull(),
  key: text("key").notNull(),
  value: text("value").notNull(),
}, (t) => [primaryKey({ columns: [t.eventId, t.key] }), index("ref_lookup").on(t.key, t.value)]);

/** Minimal projection of Dynamics rows needed for reconciliation. Refreshed on each CRM sync. */
export const crmRecords = pgTable("crm_records", {
  entity: text("entity").notNull(),
  id: text("id").notNull(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  emailNorm: text("email_norm"),
  phoneNorm: text("phone_norm"),
  nameNorm: text("name_norm"),
  sourceRef: text("source_ref"),
  regardingId: text("regarding_id"),
  createdOn: ts("created_on"),
  seenAt: ts("seen_at").notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.entity, t.id] }),
  index("crm_email").on(t.entity, t.emailNorm), index("crm_phone").on(t.entity, t.phoneNorm),
  index("crm_ref").on(t.sourceRef), index("crm_regarding").on(t.regardingId), index("crm_created").on(t.entity, t.createdOn),
]);

/** Proposed actions: the human approval centre and the execution log in one table. */
export const actions = pgTable("actions", {
  id: id(),
  enquiryId: text("enquiry_id"),
  type: text("type").notNull(),
  ruleId: text("rule_id"),
  summary: text("summary").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  status: text("status").notNull().default("pending"), // pending | approved | rejected | executed | dry_run | failed | superseded
  dryRun: boolean("dry_run").notNull().default(true),
  attempts: integer("attempts").notNull().default(0),
  result: jsonb("result").$type<Record<string, unknown>>(),
  error: text("error"),
  createdAt: ts("created_at").notNull().defaultNow(),
  decidedBy: text("decided_by"),
  decidedAt: ts("decided_at"),
  decisionNote: text("decision_note"),
  executedAt: ts("executed_at"),
  /** Fingerprint of the enquiry when this was proposed or last reviewed; approval is refused if it no longer matches. */
  basis: text("basis"),
}, (t) => [index("actions_status").on(t.status), index("actions_enquiry").on(t.enquiryId)]);

export const automationRules = pgTable("automation_rules", {
  id: id(),
  name: text("name").notNull(),
  description: text("description"),
  trigger: text("trigger").notNull(), // enquiry status that fires the rule, or "any"
  conditions: jsonb("conditions").$type<{ department?: string; originalSource?: string; category?: string; minAgeMinutes?: number }>().notNull().default({}),
  action: text("action").notNull(),
  params: jsonb("params").$type<Record<string, unknown>>().notNull().default({}),
  enabled: boolean("enabled").notNull().default(true),
  dryRun: boolean("dry_run").notNull().default(true),
  requiresApproval: boolean("requires_approval").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(100),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  updatedBy: text("updated_by"),
});

export const jobs = pgTable("jobs", {
  id: id(),
  type: text("type").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
  dedupeKey: text("dedupe_key").unique(),
  status: text("status").notNull().default("queued"), // queued | running | done | failed | dead
  runAt: ts("run_at").notNull().defaultNow(),
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(5),
  lockedAt: ts("locked_at"),
  lockedBy: text("locked_by"),
  lastError: text("last_error"),
  result: jsonb("result").$type<Record<string, unknown>>(),
  createdAt: ts("created_at").notNull().defaultNow(),
  finishedAt: ts("finished_at"),
}, (t) => [index("jobs_due").on(t.status, t.runAt)]);

/** Append-only, hash-chained. Application code never updates or deletes rows here. */
export const auditLog = pgTable("audit_log", {
  seq: serial("seq").primaryKey(),
  at: ts("at").notNull().defaultNow(),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  entityType: text("entity_type"),
  entityId: text("entity_id"),
  detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
  prevHash: text("prev_hash").notNull(),
  hash: text("hash").notNull(),
}, (t) => [index("audit_entity").on(t.entityType, t.entityId), index("audit_at").on(t.at)]);

export const reports = pgTable("reports", {
  id: id(),
  reportDate: text("report_date").notNull().unique(), // YYYY-MM-DD (UTC day covered)
  generatedAt: ts("generated_at").notNull().defaultNow(),
  data: jsonb("data").$type<Record<string, unknown>>().notNull(),
  delivery: text("delivery").notNull().default("not_sent"), // sent | not_sent | mock | failed
  deliveryDetail: text("delivery_detail"),
});

/** Webhook replay protection: one row per accepted delivery id. */
export const webhookDeliveries = pgTable("webhook_deliveries", {
  sourceId: text("source_id").notNull(),
  deliveryId: text("delivery_id").notNull(),
  receivedAt: ts("received_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.sourceId, t.deliveryId] })]);

/* ───────────── PR AI — Dynamics Automation Suite: workflow, agent, integration and testing modules ───────────── */

export const workflows = pgTable("workflows", {
  id: id(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  description: text("description"),
  module: text("module").notNull().default("lead"), // which business module owns it
  enabled: boolean("enabled").notNull().default(true),
  draft: jsonb("draft").$type<WorkflowDefinition>().notNull(),
  draftUpdatedAt: ts("draft_updated_at").notNull().defaultNow(),
  draftUpdatedBy: text("draft_updated_by"),
  testingVersion: integer("testing_version"),
  productionVersion: integer("production_version"),
  productionSince: ts("production_since"),
  webhookSecretEnc: text("webhook_secret_enc"),
  lastScheduledAt: ts("last_scheduled_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/** Immutable published definitions. Promotion and rollback only move the testing/production pointers. */
export const workflowVersions = pgTable("workflow_versions", {
  id: id(),
  workflowId: text("workflow_id").notNull(),
  version: integer("version").notNull(),
  definition: jsonb("definition").$type<WorkflowDefinition>().notNull(),
  note: text("note"),
  createdBy: text("created_by").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("wf_version").on(t.workflowId, t.version)]);

export const workflowRuns = pgTable("workflow_runs", {
  id: id(),
  workflowId: text("workflow_id").notNull(),
  version: integer("version"), // null = draft
  environment: text("environment").notNull(), // draft | testing | production
  mode: text("mode").notNull(), // live | dry_run | simulation
  status: text("status").notNull().default("queued"), // queued | running | waiting_approval | succeeded | failed | dead | cancelled
  triggerType: text("trigger_type").notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  enquiryId: text("enquiry_id"),
  definition: jsonb("definition").$type<WorkflowDefinition>().notNull(), // snapshot: a run never changes shape mid-flight
  context: jsonb("context").$type<Record<string, unknown>>().notNull().default({}),
  frontier: jsonb("frontier").$type<string[]>().notNull().default([]),
  mocks: jsonb("mocks").$type<Record<string, unknown>>(),
  cancelRequested: boolean("cancel_requested").notNull().default(false),
  error: text("error"),
  startedBy: text("started_by").notNull().default("system"),
  createdAt: ts("created_at").notNull().defaultNow(),
  startedAt: ts("started_at"),
  finishedAt: ts("finished_at"),
}, (t) => [index("wf_runs_wf").on(t.workflowId, t.createdAt), index("wf_runs_status").on(t.status)]);

export const workflowRunSteps = pgTable("workflow_run_steps", {
  id: id(),
  runId: text("run_id").notNull(),
  nodeId: text("node_id").notNull(),
  nodeType: text("node_type").notNull(),
  status: text("status").notNull(), // running | succeeded | failed | waiting | skipped | retrying
  attempts: integer("attempts").notNull().default(0),
  input: jsonb("input").$type<Record<string, unknown>>(),
  output: jsonb("output").$type<Record<string, unknown>>(),
  error: text("error"),
  actionId: text("action_id"),
  startedAt: ts("started_at").notNull().defaultNow(),
  finishedAt: ts("finished_at"),
}, (t) => [uniqueIndex("wf_step").on(t.runId, t.nodeId), index("wf_step_action").on(t.actionId)]);

export const agents = pgTable("agents", {
  id: id(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  role: text("role").notNull(),
  description: text("description"),
  instructions: text("instructions").notNull().default(""),
  integrationId: text("integration_id"), // LLM provider; null = deterministic built-in logic only
  model: text("model"),
  allowedTools: jsonb("allowed_tools").$type<string[]>().notNull().default([]),
  maxSteps: integer("max_steps").notNull().default(6),
  enabled: boolean("enabled").notNull().default(true),
  builtin: boolean("builtin").notNull().default(false),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const integrations = pgTable("integrations", {
  id: id(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  config: jsonb("config").$type<Record<string, string>>().notNull().default({}),
  secretsEnc: text("secrets_enc"), // AES-256-GCM; write-only from the UI, never sent to the browser or a model
  enabled: boolean("enabled").notNull().default(true),
  status: text("status").notNull().default("unknown"), // healthy | failed | unknown
  lastCheckedAt: ts("last_checked_at"),
  lastError: text("last_error"),
  lastLatencyMs: integer("last_latency_ms"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/** One row per model call or outbound integration call: token and API consumption monitoring. */
export const usageEvents = pgTable("usage_events", {
  id: serial("id").primaryKey(),
  at: ts("at").notNull().defaultNow(),
  kind: text("kind").notNull(), // llm | api | mcp
  provider: text("provider").notNull(),
  integrationId: text("integration_id"),
  model: text("model"),
  agentKey: text("agent_key"),
  runId: text("run_id"),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  ok: boolean("ok").notNull().default(true),
  ms: integer("ms").notNull().default(0),
}, (t) => [index("usage_at").on(t.at)]);

export const testCases = pgTable("test_cases", {
  id: id(),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // workflow | agent | duplicate
  target: text("target").notNull(), // workflow key or agent key
  input: jsonb("input").$type<Record<string, unknown>>().notNull().default({}),
  mocks: jsonb("mocks").$type<Record<string, unknown>>().notNull().default({}),
  expect: jsonb("expect").$type<Record<string, unknown>>().notNull().default({}),
  builtin: boolean("builtin").notNull().default(false),
  lastStatus: text("last_status"), // passed | failed
  lastRunAt: ts("last_run_at"),
  lastResult: jsonb("last_result").$type<Record<string, unknown>>(),
});

/** In-application alerts. One open row per condition (dedupeKey): repeats are counted, not repeated. */
export const notifications = pgTable("notifications", {
  id: id(),
  kind: text("kind").notNull(), // sla_breached | sla_at_risk | source_failed | job_dead | action_failed | approval_expired
  severity: text("severity").notNull().default("warning"), // info | warning | critical
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  link: text("link"),
  entityType: text("entity_type"),
  entityId: text("entity_id"),
  department: text("department"),
  dedupeKey: text("dedupe_key").notNull(),
  count: integer("count").notNull().default(1),
  suppressed: integer("suppressed").notNull().default(0),
  status: text("status").notNull().default("open"), // open | acknowledged
  firstAt: ts("first_at").notNull().defaultNow(),
  lastAt: ts("last_at").notNull().defaultNow(),
  acknowledgedBy: text("acknowledged_by"),
  acknowledgedAt: ts("acknowledged_at"),
  cooldownUntil: ts("cooldown_until"),
  delivery: jsonb("delivery").$type<{ channel: string; at: string; ok: boolean; detail: string }[]>().notNull().default([]),
}, (t) => [index("notifications_status").on(t.status, t.lastAt), index("notifications_dedupe").on(t.dedupeKey)]);

/** Server-side record of each sign-in. A session cookie is honoured only while its row exists, is unexpired and is not revoked. */
export const sessions = pgTable("sessions", {
  id: id(),
  userId: text("user_id").notNull(),
  name: text("name").notNull().default(""),
  email: text("email").notNull().default(""),
  roles: jsonb("roles").$type<string[]>().notNull().default([]),
  departments: jsonb("departments").$type<string[]>().notNull().default([]),
  createdAt: ts("created_at").notNull().defaultNow(),
  expiresAt: ts("expires_at").notNull(),
  revokedAt: ts("revoked_at"),
  revokedBy: text("revoked_by"),
}, (t) => [index("sessions_user").on(t.userId)]);

/** One row per outage of a source connection, with what happened in order. Closed when the source next succeeds. */
export const incidents = pgTable("incidents", {
  id: id(),
  sourceId: text("source_id").notNull(),
  sourceName: text("source_name").notNull(),
  startedAt: ts("started_at").notNull(),
  endedAt: ts("ended_at"),
  failures: integer("failures").notNull().default(0),
  timeline: jsonb("timeline").$type<{ at: string; event: string; detail?: string }[]>().notNull().default([]),
}, (t) => [index("incidents_source").on(t.sourceId, t.startedAt)]);

/** Where the audit chain restarts after older rows were removed under the retention setting. */
export const auditAnchors = pgTable("audit_anchors", {
  id: id(),
  uptoSeq: integer("upto_seq").notNull(),
  hash: text("hash").notNull(),
  rowsRemoved: integer("rows_removed").notNull(),
  at: ts("at").notNull().defaultNow(),
});

/** A named set of enquiry-list filters, private to the person who saved it. */
export const savedViews = pgTable("saved_views", {
  id: id(),
  userId: text("user_id").notNull(),
  name: text("name").notNull(),
  query: text("query").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("saved_views_user").on(t.userId)]);

/** Questions put to the Lead Assistant and what it answered, so an answer can be re-read and audited. */
export const assistantMessages = pgTable("assistant_messages", {
  id: id(),
  userId: text("user_id").notNull(),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  engine: text("engine").notNull(), // built-in | model
  records: jsonb("records").$type<{ label: string; href: string }[]>().notNull().default([]),
  facts: jsonb("facts").$type<{ label: string; value: string; href?: string }[]>().notNull().default([]),
  warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("assistant_user").on(t.userId, t.createdAt)]);

/* ───────────── PR AI — Connect: schema discovery, mappings, WordPress sites, connector switches ───────────── */

/** What discovery found in one Dataverse environment. Names and types only: never record data. */
export const dataverseTables = pgTable("dataverse_tables", {
  sourceId: text("source_id").notNull(),
  logicalName: text("logical_name").notNull(),
  displayName: text("display_name"),
  entitySetName: text("entity_set_name"),
  custom: boolean("custom").notNull().default(false),
  primaryId: text("primary_id"),
  primaryName: text("primary_name"),
  /** Columns, choices and relationships; filled when an administrator inspects the table. */
  detail: jsonb("detail").$type<import("@/modules/connect/types").TableDetail>(),
  discoveredAt: ts("discovered_at").notNull().defaultNow(),
  detailAt: ts("detail_at"),
}, (t) => [primaryKey({ columns: [t.sourceId, t.logicalName] })]);

/** Administrator's mapping from a business entity (course, price…) to a discovered table and its columns. */
export const entityMappings = pgTable("entity_mappings", {
  id: id(),
  sourceId: text("source_id").notNull(),
  entity: text("entity").notNull(),
  tableName: text("table_name").notNull(),
  columns: jsonb("columns").$type<Record<string, string>>().notNull().default({}),
  choiceMaps: jsonb("choice_maps").$type<Record<string, Record<string, string>>>().notNull().default({}),
  mode: text("mode").notNull().default("read"), // read | read_write (writes still need approval, CLAUDE.md rule 3)
  updatedAt: ts("updated_at").notNull().defaultNow(),
  updatedBy: text("updated_by"),
}, (t) => [uniqueIndex("entity_mapping_unique").on(t.sourceId, t.entity)]);

/** A WordPress site allowed to call the Connect API. The signing secret is stored encrypted and shown once. */
export const wpSites = pgTable("wp_sites", {
  id: id(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  environment: text("environment").notNull().default("sandbox"), // sandbox | production
  keyId: text("key_id").notNull().unique(),
  secretEnc: text("secret_enc").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  status: text("status").notNull().default("unknown"), // healthy | failed | unknown
  lastSeenAt: ts("last_seen_at"),
  lastError: text("last_error"),
  info: jsonb("info").$type<{ wordpress?: string; php?: string; plugins?: Record<string, string>; siteUrl?: string }>().notNull().default({}),
  portalEnabled: boolean("portal_enabled").notNull().default(false), // customer portal is opt-in per site
  leadSourceId: text("lead_source_id"), // the Lead Sources row enquiries from this site are filed under
  createdAt: ts("created_at").notNull().defaultNow(),
  createdBy: text("created_by"),
});

/** Replay protection for signed site requests: one row per accepted nonce. */
export const wpNonces = pgTable("wp_nonces", {
  siteId: text("site_id").notNull(),
  nonce: text("nonce").notNull(),
  at: ts("at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.siteId, t.nonce] }), index("wp_nonces_at").on(t.at)]);

/** Problems reported by the WordPress plugins (centralised error reporting). No visitor data. */
export const wpReports = pgTable("wp_reports", {
  id: serial("id").primaryKey(),
  siteId: text("site_id").notNull(),
  at: ts("at").notNull().defaultNow(),
  plugin: text("plugin").notNull(),
  level: text("level").notNull(), // info | warning | error
  code: text("code").notNull(),
  message: text("message").notNull(),
}, (t) => [index("wp_reports_site").on(t.siteId, t.at)]);

/** Marketplace switch per connector. Absent row = the manifest's default. */
export const connectorStates = pgTable("connector_states", {
  key: text("key").primaryKey(),
  enabled: boolean("enabled").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  updatedBy: text("updated_by"),
});

/* ───────────── PR AI Connect phases 2–5: catalogue, publication, bookings, portal ───────────── */

/** Records read from Dynamics through an entity mapping, held here so websites never depend on Dynamics being up. */
export const catalogRecords = pgTable("catalog_records", {
  sourceId: text("source_id").notNull(),
  entity: text("entity").notNull(), // course | price | session
  externalId: text("external_id").notNull(),
  data: jsonb("data").$type<Record<string, string | number | boolean | null>>().notNull(),
  hash: text("hash").notNull(),
  gone: boolean("gone").notNull().default(false), // no longer returned by Dynamics
  syncedAt: ts("synced_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.sourceId, t.entity, t.externalId] })]);

/** One row per entity per sync run. A failed read is recorded as a failure, never as zero records. */
export const catalogSyncs = pgTable("catalog_syncs", {
  id: serial("id").primaryKey(),
  sourceId: text("source_id").notNull(),
  entity: text("entity").notNull(),
  at: ts("at").notNull().defaultNow(),
  ok: boolean("ok").notNull(),
  read: integer("read").notNull().default(0),
  changed: integer("changed").notNull().default(0),
  error: text("error"),
}, (t) => [index("catalog_syncs_at").on(t.sourceId, t.entity, t.at)]);

/** What websites are given. Changes only when a person approves a publication. */
export const publishedItems = pgTable("published_items", {
  kind: text("kind").notNull(), // course | price
  externalId: text("external_id").notNull(),
  data: jsonb("data").$type<Record<string, string | number | boolean | null>>().notNull(),
  publishedAt: ts("published_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.kind, t.externalId] })]);

export type PublicationChange = { externalId: string; type: "add" | "update" | "remove"; before: Record<string, string | number | boolean | null> | null; after: Record<string, string | number | boolean | null> | null };
/** A proposed set of changes to the published catalogue, with the before-values needed to roll it back. */
export const publications = pgTable("publications", {
  id: id(),
  version: serial("version"),
  kind: text("kind").notNull(), // course | price
  status: text("status").notNull().default("pending"), // pending | approved | rejected | superseded | rolled_back
  changes: jsonb("changes").$type<PublicationChange[]>().notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  decidedAt: ts("decided_at"),
  decidedBy: text("decided_by"),
  note: text("note"),
}, (t) => [index("publications_kind").on(t.kind, t.status)]);

/** A request for places made on a website. Never a confirmed booking: a person decides. */
export const bookingRequests = pgTable("booking_requests", {
  id: id(),
  reference: text("reference").notNull().unique(),
  siteId: text("site_id").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  sessionId: text("session_id").notNull(),
  courseTitle: text("course_title"),
  startsAt: text("starts_at"),
  places: integer("places").notNull(),
  contact: jsonb("contact").$type<{ name: string; email: string; phone?: string; company?: string }>().notNull(),
  organisation: text("organisation"), // set by staff when accepting; used for portal access
  status: text("status").notNull(), // pending_review | accepted | declined | unavailable | unverified
  availability: jsonb("availability").$type<{ authoritative: boolean; placesLeft: number | null; checkedAt: string; reason?: string }>().notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
  decidedAt: ts("decided_at"),
  decidedBy: text("decided_by"),
}, (t) => [uniqueIndex("booking_requests_idem").on(t.siteId, t.idempotencyKey), index("booking_requests_status").on(t.status, t.createdAt)]);

/** Who may see booking requests through the customer portal. Managed by administrators only. */
export const portalAccess = pgTable("portal_access", {
  email: text("email").primaryKey(), // lower case
  organisation: text("organisation"), // also see requests staff assigned to this organisation
  enabled: boolean("enabled").notNull().default(true),
  createdAt: ts("created_at").notNull().defaultNow(),
  createdBy: text("created_by"),
});
