/**
 * The specialist agents shipped with the suite. Each has: a fixed output contract (zod), the tools it
 * may ever use, and deterministic built-in logic. The built-in logic is the default engine and the
 * safety net: when no model is configured, AI is switched off, or a model's answer fails validation,
 * the agent still returns an explainable result.
 */
import { desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { type Db, schema } from "@/db/client";
import { CATEGORIES, type Category } from "@/domain/types";
import { classifyLead, extractLead, findDuplicates, scoreLead, validateLead, type Enquiry } from "@/modules/leads/pipeline";

const { sources, workflowRuns, workflowRunSteps, jobs, integrations } = schema;
export type FallbackInput = { db: Db; task: string; text: string; enquiry?: Enquiry };
export type BuiltinAgent = { key: string; name: string; role: string; description: string; instructions: string; tools: string[]; output: z.ZodType; outputHint: string; fallback(i: FallbackInput): Promise<Record<string, unknown>> };

const nullable = z.string().max(200).nullish();
const need = (i: FallbackInput) => { if (!i.enquiry) throw new Error("This agent needs an enquiry to work on"); return i.enquiry; };

export const BUILTIN_AGENTS: BuiltinAgent[] = [
  {
    key: "lead-extraction", name: "Lead extraction", role: "lead_extraction", tools: ["enquiry_get"],
    description: "Reads contact details out of emails and free-text submissions.",
    instructions: "Extract the sender's contact details from the supplied text. Copy values exactly as written. Use null for anything not present.",
    output: z.object({ name: nullable, email: nullable, phone: nullable, company: nullable, confidence: z.number().min(0).max(1) }),
    outputHint: `{"name": string|null, "email": string|null, "phone": string|null, "company": string|null, "confidence": 0-1}`,
    async fallback(i) { const x = extractLead(i.text || i.enquiry?.description || ""); return { name: x.contact.name ?? null, email: x.contact.email ?? null, phone: x.contact.phone ?? null, company: x.contact.company ?? null, confidence: x.confidence }; },
  },
  {
    key: "lead-qualification", name: "Lead qualification", role: "lead_qualification", tools: ["enquiry_get", "lead_score", "enquiry_find_similar", "lead_classify"],
    description: "Scores an enquiry and explains whether it is worth a salesperson's time.",
    instructions: "Decide how well qualified this enquiry is as a sales lead. Use lead_score as the baseline and adjust by at most 15 points with a stated reason.",
    output: z.object({ score: z.number().min(0).max(100), qualified: z.boolean(), category: z.enum(Object.keys(CATEGORIES) as [Category, ...Category[]]), reasons: z.array(z.string().max(300)).max(12) }),
    outputHint: `{"score": 0-100, "qualified": boolean, "category": one of ${Object.keys(CATEGORIES).join(" | ")}, "reasons": string[]}`,
    async fallback(i) { const e = need(i), c = e.categoryConfidence == null ? classifyLead(e).category : (e.category as Category), d = await findDuplicates(i.db, e), s = scoreLead({ ...e, category: c }, { duplicate: d.isDuplicate, possibleDuplicate: d.possibleDuplicate }); return { score: s.score, qualified: s.qualified, category: c, reasons: s.reasons }; },
  },
  {
    key: "data-validation", name: "Data validation", role: "data_validation", tools: ["enquiry_get", "lead_validate"],
    description: "Checks that an enquiry is complete and usable before it reaches the CRM.",
    instructions: "Check the enquiry's data quality. Report every problem that would stop a salesperson contacting this person.",
    output: z.object({ valid: z.boolean(), issues: z.array(z.string().max(300)).max(12) }),
    outputHint: `{"valid": boolean, "issues": string[]}`,
    async fallback(i) { const v = validateLead(need(i)); return { valid: v.valid, issues: v.issues }; },
  },
  {
    key: "duplicate-detection", name: "Duplicate detection", role: "duplicate_detection", tools: ["enquiry_get", "enquiry_find_similar", "crm_find_matches"],
    description: "Decides whether an enquiry repeats one already held here or in Dynamics. Never merges.",
    instructions: "Decide whether this enquiry duplicates an existing enquiry or Dynamics lead. The same email address alone is not enough: the same customer may send several legitimate enquiries.",
    output: z.object({ isDuplicate: z.boolean(), confidence: z.number().min(0).max(1), matches: z.array(z.string().max(200)).max(8), reasons: z.array(z.string().max(300)).max(12) }),
    outputHint: `{"isDuplicate": boolean, "confidence": 0-1, "matches": string[], "reasons": string[]}`,
    async fallback(i) { const d = await findDuplicates(i.db, need(i)); return { isDuplicate: d.isDuplicate, confidence: d.topConfidence, matches: d.candidates.map((c) => `${c.label} (${Math.round(c.confidence * 100)}%)`), reasons: d.candidates[0]?.reasons ?? ["no enquiry or Dynamics lead shares this email address or phone number"] }; },
  },
  {
    key: "crm-administration", name: "CRM administration", role: "crm_administration", tools: ["enquiry_get", "crm_find_matches", "enquiry_find_similar", "crm_propose_lead", "crm_propose_task"],
    description: "Works out what is missing in Dynamics for an enquiry and proposes it for human approval.",
    instructions: "Work out what Dynamics 365 record or task is missing for this enquiry and propose it with the propose tools. Propose at most one lead and one task. If nothing is needed, say so.",
    output: z.object({ recommendation: z.enum(["create_lead", "create_task", "none", "review"]), summary: z.string().max(600) }),
    outputHint: `{"recommendation": "create_lead" | "create_task" | "none" | "review", "summary": string}`,
    async fallback(i) {
      const e = need(i), r = e.recommendation;
      const rec = r?.action === "create_lead" || r?.action === "create_task" ? r.action : e.status === "requires_manual_review" || e.status === "potential_duplicate_lead" ? "review" : "none";
      return { recommendation: rec, summary: r?.summary ?? e.explanation };
    },
  },
  {
    key: "customer-communications", name: "Customer communications", role: "customer_communications", tools: ["enquiry_get", "notify_propose"],
    description: "Drafts a reply for a member of staff to review and send. It never sends anything to a customer.",
    instructions: "Draft a short, polite acknowledgement a member of staff could send in reply to this enquiry. British English. Do not promise prices, dates or outcomes. Do not include links.",
    output: z.object({ subject: z.string().max(160), body: z.string().max(2000) }),
    outputHint: `{"subject": string, "body": string}`,
    async fallback(i) { const e = need(i), first = (e.contactName ?? "").trim().split(/\s+/)[0]; return { subject: `Your enquiry (ENQ-${e.ref})`, body: `Dear ${first || "Sir or Madam"},\n\nThank you for your enquiry${e.formName ? ` about ${e.formName}` : ""}. A member of our team will be in touch shortly.\n\nKind regards` }; },
  },
  {
    key: "workflow-monitoring", name: "Workflow monitoring", role: "workflow_monitoring", tools: ["sources_health", "runs_recent_failures"],
    description: "Summarises the health of sources, integrations, the job queue and recent workflow runs.",
    instructions: "Summarise the current health of the automation platform. List concrete issues, most serious first.",
    output: z.object({ healthy: z.boolean(), summary: z.string().max(800), issues: z.array(z.string().max(300)).max(20) }),
    outputHint: `{"healthy": boolean, "summary": string, "issues": string[]}`,
    async fallback(i) {
      const issues: string[] = [];
      for (const s of await i.db.select().from(sources).where(eq(sources.enabled, true))) if (s.status === "failed" || s.status === "degraded") issues.push(`Source “${s.name}” is ${s.status}: ${s.lastError ?? "no error recorded"}`);
      for (const g of await i.db.select().from(integrations).where(eq(integrations.status, "failed"))) issues.push(`Integration “${g.name}” failed its last check: ${g.lastError ?? ""}`);
      const since = new Date(Date.now() - 86400_000);
      const runs = await i.db.select({ status: workflowRuns.status, n: sql<number>`count(*)::int` }).from(workflowRuns).where(sql`${workflowRuns.createdAt} >= ${since}`).groupBy(workflowRuns.status);
      const n = (s: string) => runs.find((r) => r.status === s)?.n ?? 0;
      if (n("dead")) issues.push(`${n("dead")} workflow run(s) reached the dead-letter queue in the last 24 hours`);
      if (n("failed")) issues.push(`${n("failed")} workflow run(s) failed in the last 24 hours`);
      const [dead] = await i.db.select({ n: sql<number>`count(*)::int` }).from(jobs).where(eq(jobs.status, "dead"));
      if (dead.n) issues.push(`${dead.n} background job(s) are in the dead state`);
      return { healthy: !issues.length, summary: issues.length ? `${issues.length} issue(s) need attention.` : `No issues found. ${n("succeeded")} run(s) succeeded in the last 24 hours.`, issues };
    },
  },
  {
    key: "error-investigation", name: "Error investigation", role: "error_investigation", tools: ["runs_recent_failures", "sources_health"],
    description: "Explains why a workflow run failed and what to check next.",
    instructions: "Investigate the most recent workflow failures. State the most likely cause and concrete next steps for an administrator.",
    output: z.object({ summary: z.string().max(800), likelyCause: z.string().max(400), nextSteps: z.array(z.string().max(300)).max(8) }),
    outputHint: `{"summary": string, "likelyCause": string, "nextSteps": string[]}`,
    async fallback(i) {
      const runs = await i.db.select().from(workflowRuns).where(inArray(workflowRuns.status, ["failed", "dead"])).orderBy(desc(workflowRuns.createdAt)).limit(5);
      if (!runs.length) return { summary: "No failed workflow runs were found.", likelyCause: "Nothing to investigate.", nextSteps: [] };
      const steps = await i.db.select().from(workflowRunSteps).where(inArray(workflowRunSteps.runId, runs.map((r) => r.id)));
      const failed = steps.filter((s) => s.status === "failed"), msg = (failed[0]?.error ?? runs[0].error ?? "").toLowerCase();
      const [cause, next] = /credential|401|403|auth|token|api key/.test(msg) ? ["A credential was rejected or has expired.", ["Run the connectivity check for the integration in the Integration Centre.", "Renew the credential and store the new value."]]
        : /rate limit|429|throttl/.test(msg) ? ["The remote service is rate limiting requests.", ["Wait for the limit to clear; the run can then be retried.", "Lower the workflow's frequency or raise the retry back-off."]]
        : /unavailable|timeout|timed out|5\d\d|failed:/.test(msg) ? ["The remote service did not respond.", ["Check the service's status.", "Retry the run from the dead-letter list once it is back."]]
        : /not exist|disabled|needs|required|config/.test(msg) ? ["The workflow step is not configured correctly.", ["Open the workflow, fix the step named in the error and publish a new version."]]
        : ["The cause could not be classified from the error text.", ["Open the run and read the failed step's input and error."]];
      return { summary: `${runs.length} recent failed run(s). Latest: step “${failed[0]?.nodeId ?? "unknown"}” — ${failed[0]?.error ?? runs[0].error ?? "no error text"}`, likelyCause: cause, nextSteps: next };
    },
  },
];
export const builtinFor = (role: string) => BUILTIN_AGENTS.find((a) => a.role === role);

/** Idempotent: adds any built-in agent that is missing; never overwrites an administrator's changes. */
export async function seedAgents(db: Db) {
  await db.insert(schema.agents).values(BUILTIN_AGENTS.map((a) => ({ key: a.key, name: a.name, role: a.role, description: a.description, instructions: a.instructions, allowedTools: a.tools, builtin: true }))).onConflictDoNothing();
}
