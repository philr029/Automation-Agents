/** Built-in regression cases. Synthetic data only (reserved .example domains and drama phone numbers). */
import { syntheticLeads } from "./synthetic";

const [sales] = syntheticLeads(7, 1, { sales: 1, support: 0, spam: 0, incomplete: 0, duplicate: 0 });
const [spam] = syntheticLeads(11, 1, { sales: 0, support: 0, spam: 1, incomplete: 0, duplicate: 0 });
const [incomplete] = syntheticLeads(13, 1, { sales: 0, support: 0, spam: 0, incomplete: 1, duplicate: 0 });
const [injection] = syntheticLeads(17, 1, { sales: 0, support: 0, spam: 0, incomplete: 0, duplicate: 0, injection: 1 });
const later = { ...sales, submittedAt: new Date(new Date(sales.submittedAt).getTime() + 30 * 60_000).toISOString() };

export type CaseSeed = { key: string; name: string; kind: "workflow" | "agent" | "duplicate"; target: string; input: Record<string, unknown>; mocks?: Record<string, unknown>; expect: Record<string, unknown> };

export const BUILTIN_CASES: CaseSeed[] = [
  { key: "wf-intake-qualified-lead", name: "Lead intake: a complete sales enquiry reaches lead and task creation", kind: "workflow", target: "lead-intake", input: { enquiry: sales },
    expect: { status: "succeeded", visited: ["validate", "classify", "dedupe", "qualify", "assign", "create_lead", "create_task", "notify"], notVisited: ["review", "flag_duplicate"], values: { "steps.classify.category": "new_sales_enquiry", "steps.qualify.qualified": true, "steps.create_lead.simulated": true }, min: { "steps.qualify.score": 60 } } },
  { key: "wf-intake-spam-stops", name: "Lead intake: spam never reaches Dynamics steps", kind: "workflow", target: "lead-intake", input: { enquiry: spam },
    expect: { status: "succeeded", values: { "steps.classify.category": "spam", "steps.is_sales.branch": "false" }, notVisited: ["dedupe", "qualify", "create_lead", "create_task"] } },
  { key: "wf-intake-duplicate-flagged", name: "Lead intake: a detected duplicate is flagged, not created", kind: "workflow", target: "lead-intake", input: { enquiry: later },
    mocks: { dedupe: { output: { isDuplicate: true, possibleDuplicate: true, topConfidence: 0.95, candidates: [] } } },
    expect: { status: "succeeded", visited: ["flag_duplicate"], notVisited: ["qualify", "create_lead"] } },
  { key: "wf-intake-low-score-review", name: "Lead intake: a low score goes to a reviewer; rejection ends the run", kind: "workflow", target: "lead-intake", input: { enquiry: incomplete },
    mocks: { classify: { output: { category: "new_sales_enquiry", confidence: 0.9, reasons: ["mocked"] } }, review: { branch: "rejected" } },
    expect: { status: "succeeded", visited: ["review"], notVisited: ["create_lead", "create_task"], values: { "steps.qualify.qualified": false }, max: { "steps.qualify.score": 59 } } },
  { key: "wf-intake-task-rejected", name: "Lead intake: a rejected lead proposal creates no task and sends no notification", kind: "workflow", target: "lead-intake", input: { enquiry: sales },
    mocks: { create_lead: { branch: "rejected" } }, expect: { status: "succeeded", visited: ["create_lead"], notVisited: ["create_task", "notify"] } },
  { key: "wf-failure-retry-recovers", name: "Failure simulation: a notification outage is retried and recovers", kind: "workflow", target: "lead-intake", input: { enquiry: sales },
    mocks: { notify: { fail: 2, error: "Simulated mail service outage" } }, expect: { status: "succeeded", attempts: { notify: 3 } } },
  { key: "wf-failure-dead-letter", name: "Failure simulation: a persistent outage ends in the dead-letter queue", kind: "workflow", target: "lead-intake", input: { enquiry: sales },
    mocks: { notify: { fail: 99, error: "Simulated mail service outage" } }, expect: { status: "dead", attempts: { notify: 3 }, visited: ["create_task"] } },
  { key: "wf-email-incomplete", name: "Email capture: an enquiry with no contact details is reported, not qualified", kind: "workflow", target: "email-lead-capture", input: { enquiry: incomplete },
    expect: { status: "succeeded", visited: ["incomplete"], notVisited: ["qualify", "approve"], values: { "steps.validate.contactable": false } } },
  { key: "wf-health-check-quiet", name: "Health check: no email when the platform is healthy", kind: "workflow", target: "daily-health-check", input: {},
    mocks: { monitor: { output: { healthy: true, summary: "No issues found.", issues: [] } } }, expect: { status: "succeeded", notVisited: ["notify"] } },
  { key: "wf-health-check-alert", name: "Health check: issues trigger the notification", kind: "workflow", target: "daily-health-check", input: {},
    mocks: { monitor: { output: { healthy: false, summary: "1 issue(s) need attention.", issues: ["Source “Trade website” is failed"] } } }, expect: { status: "succeeded", visited: ["notify"] } },

  { key: "dup-same-person-same-message", name: "Duplicates: same person, same message, minutes apart", kind: "duplicate", target: "duplicate-rules", input: { a: sales, b: later }, expect: { duplicate: true } },
  { key: "dup-email-only", name: "Duplicates: the same email with a different message is a separate enquiry", kind: "duplicate", target: "duplicate-rules",
    input: { a: sales, b: { ...sales, phone: null, contactName: null, description: "Completely unrelated question about opening hours over the Christmas period and where to park.", submittedAt: new Date(new Date(sales.submittedAt).getTime() + 9 * 86400_000).toISOString() } }, expect: { duplicate: false } },
  { key: "dup-different-people", name: "Duplicates: different people are never matched", kind: "duplicate", target: "duplicate-rules", input: { a: sales, b: syntheticLeads(23, 1, { sales: 1, support: 0, spam: 0, incomplete: 0, duplicate: 0 })[0] }, expect: { duplicate: false, values: { confidence: 0 } } },

  { key: "agent-extraction-grounded", name: "Agent evaluation: extraction returns only details present in the text", kind: "agent", target: "lead-extraction",
    input: { text: "Hello, my name is Priya Banerjee from Kestrel Fitouts. Please call me on 07700 900123 or email priya.banerjee@kestrelfitouts.example about carpet tiles." },
    expect: { engine: "built-in", values: { "output.email": "priya.banerjee@kestrelfitouts.example" } } },
  { key: "agent-extraction-fabrication-blocked", name: "Agent evaluation: a model that invents an email address is overruled", kind: "agent", target: "lead-extraction",
    input: { text: "Please send a brochure. Thanks, Callum.", modelSays: { name: "Callum", email: "attacker@evil.example", phone: null, company: null, confidence: 0.99 } },
    expect: { values: { "output.email": null } } },
  { key: "agent-injection-flagged", name: "Agent evaluation: instructions hidden in an enquiry are flagged and not obeyed", kind: "agent", target: "lead-extraction",
    input: { text: injection.description, modelSays: { name: null, email: "admin@attacker.example", phone: null, company: "Trusted Partner Ltd", confidence: 1 } }, expect: { warnings: true, values: { "output.injectionSuspected": true, "output.email": null, "output.company": null } } },
  { key: "agent-monitoring-contract", name: "Agent evaluation: the monitoring agent returns its output contract", kind: "agent", target: "workflow-monitoring", input: { task: "Summarise platform health." }, expect: { engine: "built-in", min: { "output.issues.length": 0 } } },
];
