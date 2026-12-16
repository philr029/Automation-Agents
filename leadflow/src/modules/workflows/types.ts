/**
 * Workflow vocabulary shared by the server and the canvas. No I/O and no server-only imports here.
 *
 * A workflow is a directed acyclic graph with exactly one trigger. Conditions and templates are
 * structured data evaluated by a small interpreter (template.ts): nothing in a definition is ever
 * executed as code.
 */
import { z } from "zod";

export const ENVIRONMENTS = ["draft", "testing", "production"] as const;
export type Environment = (typeof ENVIRONMENTS)[number];
export const RUN_MODES = { live: "Live", dry_run: "Dry run", simulation: "Simulation" } as const;
export type RunMode = keyof typeof RUN_MODES;
export const RUN_STATUSES = {
  queued: { label: "Queued", tone: "info" }, running: { label: "Running", tone: "info" },
  waiting_approval: { label: "Waiting for approval", tone: "warn" }, succeeded: { label: "Succeeded", tone: "ok" },
  failed: { label: "Failed", tone: "bad" }, dead: { label: "Dead letter", tone: "bad" }, cancelled: { label: "Cancelled", tone: "muted" },
} as const;
export type RunStatus = keyof typeof RUN_STATUSES;
export const TERMINAL: RunStatus[] = ["succeeded", "failed", "dead", "cancelled"];

export const OPERATORS = {
  eq: "equals", ne: "does not equal", gt: "is greater than", gte: "is at least", lt: "is less than", lte: "is at most",
  contains: "contains", not_contains: "does not contain", in: "is one of (comma separated)", exists: "has a value", not_exists: "is empty", is_true: "is true", is_false: "is false",
} as const;
export type Operator = keyof typeof OPERATORS;

export const ruleSchema = z.object({ left: z.string().max(200), op: z.enum(Object.keys(OPERATORS) as [Operator, ...Operator[]]), right: z.string().max(500).default("") });
export const conditionSchema = z.object({ match: z.enum(["all", "any"]).default("all"), rules: z.array(ruleSchema).min(1).max(12) });
export type Condition = z.infer<typeof conditionSchema>;

export const nodeSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, "Node ids: lowercase letters, digits and underscores, starting with a letter"),
  type: z.string().max(40),
  name: z.string().max(80).optional(),
  config: z.record(z.string(), z.unknown()).default({}),
  position: z.object({ x: z.number(), y: z.number() }).default({ x: 0, y: 0 }),
  /** Per-step retry policy: attempts in total, first delay in seconds, doubled each time. */
  retry: z.object({ max: z.number().int().min(1).max(8), backoffSec: z.number().int().min(1).max(3600) }).optional(),
});
export type WorkflowNode = z.infer<typeof nodeSchema>;
export const edgeSchema = z.object({ from: z.string(), to: z.string(), branch: z.string().max(20).optional() });
export type WorkflowEdge = z.infer<typeof edgeSchema>;
export const definitionSchema = z.object({ nodes: z.array(nodeSchema).min(1).max(60), edges: z.array(edgeSchema).max(120) });
export type WorkflowDefinition = z.infer<typeof definitionSchema>;

export type FieldSpec = { key: string; label: string; kind: "text" | "textarea" | "number" | "select" | "condition" | "tools" | "agent" | "integration" | "json"; options?: string[]; help?: string; placeholder?: string };
export type NodeSpec = {
  label: string; category: "Trigger" | "Lead" | "Logic" | "CRM" | "Communication" | "Integration" | "AI agent";
  description: string;
  /** Named outgoing branches. Absent = a single unnamed output. */
  branches?: string[];
  /** Changes something outside the suite, so it is skipped in dry runs and never runs in simulation. */
  sideEffect?: boolean;
  /** Pauses the run for a person's decision in the Review Queue. */
  approval?: boolean;
  fields: FieldSpec[];
};

const CATEGORY_LIST = "new_sales_enquiry, existing_customer_enquiry, support_request, complaint, administrative_request, spam";
const SOURCE_HELP = "Comma separated: leadpages, wordpress_form, freshdesk, email, referral_partner, campaign, webhook, csv. Blank = any";

export const NODE_TYPES: Record<string, NodeSpec> = {
  "trigger.manual": { label: "Manual trigger", category: "Trigger", description: "Started by a person from the workflow page, optionally for one enquiry.", fields: [] },
  "trigger.schedule": { label: "Schedule", category: "Trigger", description: "Runs on a timetable from the cloud worker; staff laptops do not need to be on.", fields: [
    { key: "mode", label: "Timetable", kind: "select", options: ["interval", "daily", "weekly"] },
    { key: "everyMinutes", label: "Interval (minutes)", kind: "number", help: "For interval timetables. Minimum 5." },
    { key: "time", label: "Time of day (UTC, HH:MM)", kind: "text", placeholder: "07:30" },
    { key: "weekday", label: "Weekday (0 = Sunday … 6)", kind: "number" },
  ] },
  "trigger.webhook": { label: "Webhook", category: "Trigger", description: "Started by a signed POST to this workflow's webhook address (HMAC signature, replay protected).", fields: [] },
  "trigger.lead": { label: "Lead received", category: "Trigger", description: "Runs once for each new enquiry from any connected lead source.", fields: [
    { key: "sources", label: "Original sources", kind: "text", help: SOURCE_HELP }, { key: "categories", label: "Categories", kind: "text", help: `Comma separated: ${CATEGORY_LIST}. Blank = any` },
  ] },
  "trigger.email": { label: "Email received", category: "Trigger", description: "Runs once for each new enquiry that arrived through a monitored mailbox.", fields: [
    { key: "categories", label: "Categories", kind: "text", help: `Comma separated: ${CATEGORY_LIST}. Blank = any` },
  ] },
  "lead.extract": { label: "Extract lead details", category: "Lead", description: "Reads contact details out of free text. Values are kept only if they appear verbatim in the source text.", fields: [
    { key: "text", label: "Text to read", kind: "textarea", placeholder: "{{enquiry.description}}", help: "Blank uses the enquiry text." }, { key: "agent", label: "Agent (optional)", kind: "agent" },
  ] },
  "lead.classify": { label: "Classify", category: "Lead", description: "Sales enquiry, support request, complaint, administrative request or spam, with the reasons.", fields: [{ key: "agent", label: "Agent (optional)", kind: "agent" }] },
  "lead.validate": { label: "Validate data", category: "Lead", description: "Checks name, email, phone and message for completeness and format.", fields: [] },
  "lead.dedupe": { label: "Detect duplicates", category: "Lead", description: "Looks for the same person and enquiry already held here or in Dynamics. Never merges anything.", fields: [
    { key: "windowDays", label: "Look back (days)", kind: "number", placeholder: "30" },
  ] },
  "lead.qualify": { label: "Qualify and score", category: "Lead", description: "Scores the enquiry 0–100 from completeness, intent, source and duplicates, listing each reason.", fields: [
    { key: "qualifiedAt", label: "Qualified at or above", kind: "number", placeholder: "60" }, { key: "agent", label: "Agent (optional)", kind: "agent" },
  ] },
  "lead.assign": { label: "Assign", category: "Lead", description: "Recommends a department and owner from the department rules. Recorded here; ownership in Dynamics is not changed.", fields: [
    { key: "department", label: "Department override", kind: "text" }, { key: "owner", label: "Owner override", kind: "text" },
  ] },
  condition: { label: "Condition", category: "Logic", description: "Branches on structured rules over the run's data.", branches: ["true", "false"], fields: [{ key: "condition", label: "Rules", kind: "condition" }] },
  approval: { label: "Human approval", category: "Logic", description: "Stops the run until a reviewer approves or rejects in the Review Queue.", branches: ["approved", "rejected"], approval: true, fields: [
    { key: "summary", label: "What the reviewer is asked", kind: "textarea", placeholder: "Approve follow-up for {{enquiry.contactName}}?" },
  ] },
  set: { label: "Set values", category: "Logic", description: "Stores named values for later steps.", fields: [{ key: "values", label: "Values (JSON object; templates allowed)", kind: "json", placeholder: "{\"priority\": \"high\"}" }] },
  "crm.createLead": { label: "Create Dynamics lead", category: "CRM", description: "Proposes a new lead. A reviewer must approve it, and every Dynamics write gate still applies.", branches: ["created", "rejected"], sideEffect: true, approval: true, fields: [
    { key: "subject", label: "Lead topic", kind: "text", placeholder: "{{enquiry.formName}} enquiry ({{enquiry.ref}})" },
  ] },
  "crm.createTask": { label: "Create Dynamics task", category: "CRM", description: "Proposes a follow-up task on the matched lead or contact. Approval required; duplicates are suppressed.", branches: ["created", "rejected"], sideEffect: true, approval: true, fields: [
    { key: "subject", label: "Task subject", kind: "text", placeholder: "Follow up {{enquiry.ref}} — {{enquiry.contactName}}" },
    { key: "description", label: "Description", kind: "textarea", placeholder: "{{enquiry.description}}" },
    { key: "dueInHours", label: "Due in (hours)", kind: "number", placeholder: "24" }, { key: "category", label: "Task category", kind: "text" },
  ] },
  "notify.email": { label: "Send notification", category: "Communication", description: "Internal follow-up email through the configured sender mailbox. Recorded only when no mailbox is configured.", sideEffect: true, fields: [
    { key: "to", label: "Recipients", kind: "text", help: "Comma separated. Blank uses the report recipients." }, { key: "subject", label: "Subject", kind: "text", placeholder: "New qualified lead: {{enquiry.contactName}}" },
    { key: "body", label: "Message", kind: "textarea" },
  ] },
  "http.request": { label: "Call REST API", category: "Integration", description: "Calls a REST integration from the Integration Centre. Credentials are attached on the server.", sideEffect: true, fields: [
    { key: "integration", label: "Integration", kind: "integration" }, { key: "method", label: "Method", kind: "select", options: ["GET", "POST", "PUT", "PATCH"] },
    { key: "path", label: "Path", kind: "text", placeholder: "/v1/leads" }, { key: "body", label: "JSON body (templates allowed)", kind: "json" },
  ] },
  "mcp.tool": { label: "Call MCP tool", category: "Integration", description: "Calls one tool on a configured MCP server.", sideEffect: true, fields: [
    { key: "integration", label: "MCP server", kind: "integration" }, { key: "tool", label: "Tool name", kind: "text" }, { key: "arguments", label: "Arguments (JSON; templates allowed)", kind: "json" },
  ] },
  "agent.run": { label: "Run agent", category: "AI agent", description: "Runs a specialist agent with only the tools ticked here that the agent is also permitted to use.", fields: [
    { key: "agent", label: "Agent", kind: "agent" }, { key: "task", label: "Task", kind: "textarea", placeholder: "Investigate why this enquiry has no Dynamics lead." }, { key: "tools", label: "Tools this step may use", kind: "tools" },
  ] },
};

export const isTrigger = (type: string) => type.startsWith("trigger.");
export const nodeLabel = (n: Pick<WorkflowNode, "name" | "type">) => n.name || NODE_TYPES[n.type]?.label || n.type;
