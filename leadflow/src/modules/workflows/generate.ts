/**
 * Natural language → workflow draft.
 *
 * The default generator is deterministic: it recognises the trigger, the lead steps and the conditions
 * named in the description and assembles them in a safe order. When an AI integration is chosen, the
 * model proposes the definition instead; its answer is untrusted, so it is parsed, validated with the
 * same validator as hand-built workflows, and discarded in favour of the deterministic draft if invalid.
 * Either way the result is only ever a draft for a person to review on the canvas.
 */
import type { Db } from "@/db/client";
import { getSettings } from "@/lib/store";
import { fence, GUARD_PROMPT } from "@/modules/agents/guard";
import { providerFor, type Provider } from "@/modules/agents/providers";
import { getIntegration, recordUsage } from "@/modules/integrations/store";
import { known } from "./store";
import { NODE_TYPES, type Condition, type WorkflowDefinition, type WorkflowEdge, type WorkflowNode } from "./types";
import { validateWorkflow } from "./validate";

export type Generated = { definition: WorkflowDefinition; name: string; method: "rules" | "ai"; notes: string[] };

const has = (t: string, ...res: RegExp[]) => res.some((r) => r.test(t));
const rule = (left: string, op: Condition["rules"][number]["op"], right = ""): Condition => ({ match: "all", rules: [{ left, op, right }] });

function triggerFrom(t: string, notes: string[]): WorkflowNode {
  const at = t.match(/\b(?:at|by)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/);
  let hour = at ? Number(at[1]) : 7;
  if (at?.[3] === "pm" && hour < 12) hour += 12;
  if (at?.[3] === "am" && hour === 12) hour = 0;
  const time = `${String(Math.min(23, hour)).padStart(2, "0")}:${at?.[2] ?? "00"}`;
  const every = t.match(/every\s+(\d+)\s*(minute|min|hour)/);
  const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const day = days.findIndex((d) => t.includes(d));
  let type = "trigger.manual", config: Record<string, unknown> = {};
  if (every) { type = "trigger.schedule"; config = { mode: "interval", everyMinutes: Math.max(5, Number(every[1]) * (every[2] === "hour" ? 60 : 1)) }; }
  else if (has(t, /\bhourly\b|every hour/)) { type = "trigger.schedule"; config = { mode: "interval", everyMinutes: 60 }; }
  else if (has(t, /\bweekly\b|every week/) || (day >= 0 && has(t, /\bevery\b/))) { type = "trigger.schedule"; config = { mode: "weekly", time, weekday: day >= 0 ? day : 1 }; }
  else if (has(t, /\bdaily\b|every (day|morning|evening|night)|each (day|morning)/)) { type = "trigger.schedule"; config = { mode: "daily", time: at ? time : has(t, /evening|night/) ? "18:00" : "07:00" }; }
  else if (has(t, /webhook|http post|api call(s)? (comes|arrives)/)) type = "trigger.webhook";
  else if (has(t, /\b(when|whenever|for (each|every)|as soon as)\s+(an?\s+|new\s+|any\s+|the\s+)*(e-?mail|message)\b/, /\b(e-?mail|mailbox|inbox)\b[^.,]{0,30}\b(arrives?|received|comes? in|lands?)\b/)) type = "trigger.email";
  else if (has(t, /\b(when|whenever|for (each|every)|as soon as|on)\b[^.]*\b(lead|enquir|inquir|form|submission|ticket)/, /\bnew (lead|enquir|inquir|submission)/)) {
    type = "trigger.lead";
    const srcs = [["leadpages", /leadpages/], ["wordpress_form", /wordpress|contact form|flamingo/], ["freshdesk", /freshdesk|ticket/], ["webhook", /webhook/]].filter(([, r]) => (r as RegExp).test(t)).map(([s]) => s as string);
    if (srcs.length) config = { sources: srcs.join(", ") };
  } else notes.push("No trigger was recognised, so the draft starts manually. Change the trigger on the canvas if it should run by itself.");
  if (type === "trigger.schedule") notes.push("Schedule times are UTC.");
  return { id: "trigger", type, config, position: { x: 0, y: 0 } };
}

/** Deterministic generator. Steps are placed in dependency order regardless of the order they were mentioned in. */
export function generateFromText(description: string): Generated {
  const t = ` ${description.toLowerCase().replace(/\s+/g, " ")} `, notes: string[] = [];
  const nodes: WorkflowNode[] = [triggerFrom(t, notes)], edges: WorkflowEdge[] = [];
  let tail: { id: string; branch?: string } = { id: "trigger" }, col = 0;
  const add = (id: string, type: string, config: Record<string, unknown> = {}, name?: string, exit?: string) => {
    nodes.push({ id, type, name, config, position: { x: 60 + ++col * 250, y: 140 } });
    edges.push({ from: tail.id, to: id, ...(tail.branch ? { branch: tail.branch } : {}) });
    tail = { id, branch: exit };
  };
  nodes[0].position = { x: 60, y: 140 };
  const scheduled = nodes[0].type === "trigger.schedule";
  const wantsLead = has(t, /create (a |the |an? new )?(dynamics |crm |d365 )?lead|add (it |them )?to (dynamics|the crm|crm)|lead in (dynamics|crm)|crm record/);
  const wantsTask = has(t, /\btask\b|follow[- ]?up (activity|action)|call ?back/);
  const wantsQualify = has(t, /qualif|scor(e|ing)|priorit|hot lead|high[- ]value/);
  const wantsDedupe = has(t, /duplicat|dedup|already (exist|in dynamics|in the crm)|same (person|customer)/);
  const isLeadFlow = !scheduled || wantsLead || wantsTask || wantsQualify;

  if (has(t, /health|monitor|status of the (platform|automation|integration)|what('s| is) failing/)) add("monitor", "agent.run", { agent: "workflow-monitoring", task: "Summarise the health of the automation platform.", tools: ["sources_health", "runs_recent_failures"] });
  if (has(t, /investigat|diagnos|why .* fail|root cause/)) add("investigate", "agent.run", { agent: "error-investigation", task: "Explain the most recent failures and what to check next.", tools: ["runs_recent_failures", "sources_health"] });
  if (isLeadFlow) {
    if (has(t, /extract|parse|pull (out )?the (contact|detail)|read the (email|message)/) || nodes[0].type === "trigger.email") add("extract", "lead.extract", has(t, /\bai\b|agent|model|llm/) ? { agent: "lead-extraction" } : {});
    if (has(t, /validat|check (the )?(data|detail|email|phone)|complete(ness)?|data quality/)) add("validate", "lead.validate");
    const onlySales = has(t, /sales (lead|enquir|inquir)|only sales|not support|ignore (spam|support)|skip (spam|support)|filter out (spam|support)|genuine/);
    if (has(t, /classif|categor|triage|spam|support request|complaint/) || onlySales || wantsLead) add("classify", "lead.classify");
    if (onlySales || (wantsLead && nodes.some((n) => n.id === "classify"))) add("is_sales", "condition", { condition: rule("steps.classify.category", "in", "new_sales_enquiry,existing_customer_enquiry") }, "Is it a sales enquiry?", "true");
    if (wantsDedupe || wantsLead) { add("dedupe", "lead.dedupe", { windowDays: 30 }); add("is_new", "condition", { condition: rule("steps.dedupe.isDuplicate", "is_false") }, "Not a duplicate?", "true"); }
    if (wantsQualify) {
      const m = t.match(/(?:scor\w*|threshold)\D{0,25}(\d{2,3})/), at = m ? Math.min(100, Number(m[1])) : 60;
      add("qualify", "lead.qualify", { qualifiedAt: at });
      if (has(t, /\b(if|only|when|unless)\b[^.]*(qualif|scor|hot|high)/) || wantsLead) add("is_qualified", "condition", { condition: rule("steps.qualify.qualified", "is_true") }, "Qualified?", "true");
    }
    if (has(t, /assign|rout(e|ing)|owner|department|team/)) add("assign", "lead.assign");
  }
  if (has(t, /approv|sign[- ]?off|manager (review|check)|human (review|check)|ask (a |the )?(reviewer|manager)|review(er)? (must|should|first)/)) add("approve", "approval", { summary: "Approve the next step for {{enquiry.ref}}?" }, undefined, "approved");
  if (wantsLead) add("create_lead", "crm.createLead", {}, undefined, "created");
  if (wantsTask) add("create_task", "crm.createTask", { dueInHours: Number(t.match(/within (\d+) hours?/)?.[1]) || 24 }, undefined, "created");
  if (has(t, /notif|e-?mail (the |our )?(team|sales|manager|me|us)|e-?mail [\w.+-]+@|alert|tell (the |our )?(team|sales|manager)|let .* know|send (a |an )?(summary|message|alert|report)/)) {
    const to = [...description.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)].map((m) => m[0]).join(", ");
    const monitored = nodes.some((n) => n.id === "monitor");
    if (monitored) add("has_issues", "condition", { condition: rule("steps.monitor.healthy", "is_false") }, "Anything wrong?", "true");
    add("notify", "notify.email", { ...(to ? { to } : {}), subject: monitored ? "PR AI automation health: attention needed" : "Workflow update: {{enquiry.ref}} {{enquiry.contactName}}", body: monitored ? "{{steps.monitor.summary}}\n{{steps.monitor.issues}}" : wantsQualify ? "Score {{steps.qualify.score}}." : "Run {{run.id}} reached the notification step." });
  }
  if (nodes.length === 1) { add("validate", "lead.validate"); notes.push("No steps were recognised in the description, so the draft contains a single validation step as a starting point."); }
  if (wantsLead || wantsTask) notes.push("Dynamics steps only ever propose: each one waits in the Review Queue for approval and every write gate still applies.");
  const name = description.trim().replace(/\s+/g, " ").replace(/[.!?].*$/, "").slice(0, 60) || "Generated workflow";
  return { definition: { nodes, edges }, name: name[0].toUpperCase() + name.slice(1), method: "rules", notes };
}

const CATALOGUE = Object.entries(NODE_TYPES).map(([type, s]) => `- ${type}: ${s.description}${s.branches ? ` Outgoing branches (required on each connection): ${s.branches.join(", ")}.` : ""} Config keys: ${s.fields.map((f) => f.key).join(", ") || "none"}.`).join("\n");

/**
 * AI-assisted generation through an Integration Centre model. The description is fenced as untrusted
 * text; the reply must be a JSON definition that passes validateWorkflow, otherwise the rules draft is used.
 */
export async function generateWorkflow(db: Db, description: string, opts: { integrationKey?: string; provider?: Provider } = {}): Promise<Generated> {
  const base = generateFromText(description);
  if (!opts.integrationKey && !opts.provider) return base;
  const st = await getSettings(db);
  if (!opts.provider && (!st.ai.enabled || st.automation.killSwitch)) return { ...base, notes: [...base.notes, "AI assistance is switched off in settings, so the built-in generator was used."] };
  const started = Date.now();
  let provider: Provider | undefined, integrationId: string | undefined;
  try {
    if (opts.provider) provider = opts.provider;
    else { const i = await getIntegration(db, opts.integrationKey!); integrationId = i.id; provider = await providerFor(i); }
    const k = await known(db);
    const step = await provider.step({
      system: `${GUARD_PROMPT}\n\nYou design automation workflows for an internal lead-management platform. Reply with one JSON object and nothing else: {"nodes":[{"id","type","name"?,"config"}],"edges":[{"from","to","branch"?}]}.\nRules: exactly one trigger node; ids are lowercase snake_case; no cycles; conditions use config.condition = {"match":"all"|"any","rules":[{"left":"steps.<id>.<field>","op":"eq|ne|gt|gte|lt|lte|contains|in|exists|not_exists|is_true|is_false","right":""}]}; templates use {{enquiry.field}}, {{steps.id.field}}, {{trigger.body.field}}.\nStep types:\n${CATALOGUE}\nAgents available: ${k.agents.join(", ")}. Integrations available: ${k.integrations.join(", ") || "none"}.`,
      turns: [{ role: "user", text: `Design a workflow for this request.\n${fence("request", description, 2000)}` }], tools: [], maxTokens: 4000,
    });
    await recordUsage(db, { kind: "llm", provider: provider.name, integrationId, model: step.model ?? provider.model, agentKey: "workflow-generator", inputTokens: step.usage.input, outputTokens: step.usage.output, ms: Date.now() - started });
    if (step.stop === "refusal") return { ...base, notes: [...base.notes, "The model declined the request, so the built-in generator was used."] };
    const json = step.text.slice(step.text.indexOf("{"), step.text.lastIndexOf("}") + 1);
    const raw = JSON.parse(json) as { nodes?: { position?: unknown }[] };
    (raw.nodes ?? []).forEach((n, i) => { n.position = { x: 60 + i * 250, y: 140 }; });
    const v = validateWorkflow(raw, k);
    if (!v.ok || !v.definition) return { ...base, notes: [...base.notes, `The model's draft did not pass validation (${v.issues.find((i) => i.level === "error")?.message ?? "invalid"}), so the built-in generator was used.`] };
    return { definition: v.definition, name: base.name, method: "ai", notes: ["Drafted by the AI model and checked by the workflow validator. Review every step before publishing.", ...v.issues.filter((i) => i.level === "warning").map((i) => i.message)] };
  } catch (e) {
    if (provider) await recordUsage(db, { kind: "llm", provider: provider.name, integrationId, model: provider.model, agentKey: "workflow-generator", ok: false, ms: Date.now() - started }).catch(() => undefined);
    return { ...base, notes: [...base.notes, `AI assistance was unavailable (${(e as Error).message.slice(0, 120)}), so the built-in generator was used.`] };
  }
}
