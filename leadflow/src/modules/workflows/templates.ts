/** Reusable workflow templates. Lead automation first; each is a valid definition that can be edited on the canvas. */
import type { Condition, WorkflowDefinition, WorkflowNode } from "./types";

export type Template = { key: string; name: string; description: string; module: string; definition: WorkflowDefinition };

const cond = (left: string, op: Condition["rules"][number]["op"], right = ""): { condition: Condition } => ({ condition: { match: "all", rules: [{ left, op, right }] } });
/** Lay nodes out left to right in columns; `row` moves a node off the main line. */
const node = (id: string, type: string, col: number, row = 0, config: Record<string, unknown> = {}, name?: string): WorkflowNode => ({ id, type, name, config, position: { x: 60 + col * 250, y: 140 + row * 130 } });

export const TEMPLATES: Template[] = [
  {
    key: "lead-intake", module: "lead", name: "New lead intake and qualification",
    description: "For every new enquiry: validate, classify, check for duplicates, score, recommend an owner, then propose the Dynamics lead and follow-up task for approval.",
    definition: {
      nodes: [
        node("trigger", "trigger.lead", 0), node("validate", "lead.validate", 1), node("classify", "lead.classify", 2),
        node("is_sales", "condition", 3, 0, cond("steps.classify.category", "in", "new_sales_enquiry,existing_customer_enquiry"), "Is it a sales enquiry?"),
        node("dedupe", "lead.dedupe", 4, 0, { windowDays: 30 }),
        node("is_new", "condition", 5, 0, cond("steps.dedupe.isDuplicate", "is_false"), "Not a duplicate?"),
        node("qualify", "lead.qualify", 6, 0, { qualifiedAt: 60 }), node("assign", "lead.assign", 7),
        node("is_qualified", "condition", 8, 0, cond("steps.qualify.qualified", "is_true"), "Qualified?"),
        node("create_lead", "crm.createLead", 9), node("create_task", "crm.createTask", 10, 0, { dueInHours: 24 }),
        node("notify", "notify.email", 11, 0, { subject: "New qualified lead: {{enquiry.contactName}} ({{enquiry.ref}})", body: "Score {{steps.qualify.score}}. Recommended department: {{steps.assign.department}}." }),
        node("review", "approval", 9, 1, { summary: "{{enquiry.ref}} scored {{steps.qualify.score}} (below the qualified threshold). Create a lead anyway?" }, "Review low score"),
        node("flag_duplicate", "notify.email", 6, 1, { subject: "Possible duplicate enquiry {{enquiry.ref}}", body: "Confidence {{steps.dedupe.topConfidence}}. Nothing was merged; review it in the suite." }, "Flag duplicate"),
      ],
      edges: [
        { from: "trigger", to: "validate" }, { from: "validate", to: "classify" }, { from: "classify", to: "is_sales" },
        { from: "is_sales", to: "dedupe", branch: "true" }, { from: "dedupe", to: "is_new" },
        { from: "is_new", to: "qualify", branch: "true" }, { from: "is_new", to: "flag_duplicate", branch: "false" },
        { from: "qualify", to: "assign" }, { from: "assign", to: "is_qualified" },
        { from: "is_qualified", to: "create_lead", branch: "true" }, { from: "is_qualified", to: "review", branch: "false" },
        { from: "review", to: "create_lead", branch: "approved" },
        { from: "create_lead", to: "create_task", branch: "created" }, { from: "create_task", to: "notify", branch: "created" },
      ],
    },
  },
  {
    key: "email-lead-capture", module: "lead", name: "Email enquiry capture",
    description: "For enquiries that arrive through a monitored mailbox: extract contact details from the message, classify, validate and score, then ask a reviewer before notifying the team.",
    definition: {
      nodes: [
        node("trigger", "trigger.email", 0), node("extract", "lead.extract", 1, 0, { agent: "lead-extraction" }), node("classify", "lead.classify", 2), node("validate", "lead.validate", 3),
        node("contactable", "condition", 4, 0, cond("steps.validate.contactable", "is_true"), "Can we contact them?"),
        node("qualify", "lead.qualify", 5), node("approve", "approval", 6, 0, { summary: "Email enquiry {{enquiry.ref}} from {{enquiry.contactName}} scored {{steps.qualify.score}}. Pass to sales?" }),
        node("notify", "notify.email", 7, 0, { subject: "Email enquiry for follow-up: {{enquiry.ref}}", body: "Category {{steps.classify.category}}, score {{steps.qualify.score}}." }),
        node("incomplete", "notify.email", 5, 1, { subject: "Email enquiry {{enquiry.ref}} has no usable contact details", body: "Issues: {{steps.validate.issues}}" }, "Report incomplete"),
      ],
      edges: [
        { from: "trigger", to: "extract" }, { from: "extract", to: "classify" }, { from: "classify", to: "validate" }, { from: "validate", to: "contactable" },
        { from: "contactable", to: "qualify", branch: "true" }, { from: "contactable", to: "incomplete", branch: "false" },
        { from: "qualify", to: "approve" }, { from: "approve", to: "notify", branch: "approved" },
      ],
    },
  },
  {
    key: "missing-task-follow-up", module: "lead", name: "Follow-up task for an enquiry",
    description: "Started by a person for one enquiry: proposes a Dynamics follow-up task on the matched lead and tells the team once it exists.",
    definition: {
      nodes: [
        node("trigger", "trigger.manual", 0), node("has_lead", "condition", 1, 0, cond("enquiry.dynamicsLeadId", "exists"), "Lead linked?"),
        node("create_task", "crm.createTask", 2, 0, { dueInHours: 4, subject: "Follow up {{enquiry.ref}} — {{enquiry.contactName}}" }),
        node("notify", "notify.email", 3, 0, { subject: "Follow-up task created for {{enquiry.ref}}", body: "Created by workflow run {{run.id}}." }),
        node("create_lead", "crm.createLead", 2, 1),
      ],
      edges: [
        { from: "trigger", to: "has_lead" }, { from: "has_lead", to: "create_task", branch: "true" }, { from: "has_lead", to: "create_lead", branch: "false" },
        { from: "create_task", to: "notify", branch: "created" },
      ],
    },
  },
  {
    key: "daily-health-check", module: "platform", name: "Daily automation health check",
    description: "Every morning the monitoring agent reviews sources, integrations, the job queue and workflow runs, and emails the team only when something needs attention.",
    definition: {
      nodes: [
        node("trigger", "trigger.schedule", 0, 0, { mode: "daily", time: "06:45" }), node("monitor", "agent.run", 1, 0, { agent: "workflow-monitoring", task: "Summarise the health of the automation platform.", tools: ["sources_health", "runs_recent_failures"] }),
        node("has_issues", "condition", 2, 0, cond("steps.monitor.healthy", "is_false"), "Anything wrong?"),
        node("notify", "notify.email", 3, 0, { subject: "PR AI automation health: attention needed", body: "{{steps.monitor.summary}}\n{{steps.monitor.issues}}" }),
      ],
      edges: [{ from: "trigger", to: "monitor" }, { from: "monitor", to: "has_issues" }, { from: "has_issues", to: "notify", branch: "true" }],
    },
  },
  {
    key: "webhook-to-rest", module: "platform", name: "Webhook to REST API relay",
    description: "A signed webhook starts the run; selected fields are forwarded to a REST integration after approval. Choose the integration before publishing.",
    definition: {
      nodes: [
        node("trigger", "trigger.webhook", 0), node("has_ref", "condition", 1, 0, cond("trigger.body.reference", "exists"), "Has a reference?"),
        node("approve", "approval", 2, 0, { summary: "Forward webhook {{trigger.body.reference}} to the external system?" }),
        node("call", "http.request", 3, 0, { method: "POST", path: "/", body: "{\"reference\": \"{{trigger.body.reference}}\"}" }),
      ],
      edges: [{ from: "trigger", to: "has_ref" }, { from: "has_ref", to: "approve", branch: "true" }, { from: "approve", to: "call", branch: "approved" }],
    },
  },
];
export const templateByKey = (key: string) => TEMPLATES.find((t) => t.key === key);
