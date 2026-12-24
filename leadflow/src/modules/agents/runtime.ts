/**
 * Runs one specialist agent inside explicit limits:
 *  - tools = the agent's allow-list ∩ the calling workflow step's allow-list ∩ the role's fixed tool set;
 *  - every tool call is checked against that set and schema-validated before it runs, and logged;
 *  - the final answer must satisfy the role's output contract, and extracted values must appear in the
 *    source text; otherwise the deterministic built-in result is used and the reason is recorded;
 *  - a model is used only when AI is switched on in settings, the agent has an enabled provider, and
 *    the run is not a simulation. Otherwise the built-in logic answers.
 */
import { eq } from "drizzle-orm";
import { type Db, schema } from "@/db/client";
import { normEmail, normPhone } from "@/lib/normalise";
import { audit, getSettings } from "@/lib/store";
import { getIntegration, recordUsage } from "@/modules/integrations/store";
import type { RunMode } from "@/modules/workflows/types";
import { builtinFor } from "./builtin";
import { fence, GUARD_PROMPT, injectionSignals, sanitiseModelText } from "./guard";
import { providerFor, type Provider, type Turn } from "./providers";
import { AGENT_TOOLS, toolSchemas, type ToolContext } from "./tools";

export type AgentRunInput = { agentKey: string; task?: string; text?: string; enquiryId?: string; runId?: string; nodeId?: string; mode: RunMode; actor: string; allowTools?: string[]; provider?: Provider };
export type AgentRunResult = {
  agent: string; engine: "model" | "built-in"; model?: string; output: Record<string, unknown>;
  toolCalls: { tool: string; ok: boolean; note: string }[]; tools: string[]; warnings: string[]; usage: { inputTokens: number; outputTokens: number; calls: number };
};

const firstJson = (text: string): unknown => {
  const start = text.indexOf("{"), end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("the answer contained no JSON object");
  return JSON.parse(text.slice(start, end + 1));
};
const clean = (v: unknown): unknown => typeof v === "string" ? sanitiseModelText(v) : Array.isArray(v) ? v.map(clean) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)])) : v;

/** Extraction answers may only contain values that literally appear in the source text. */
function ground(role: string, out: Record<string, unknown>, source: string, warnings: string[]) {
  if (role !== "lead_extraction") return out;
  const text = source.toLowerCase(), digits = source.replace(/\D/g, ""), o = { ...out };
  const drop = (k: string) => { o[k] = null; warnings.push(`Discarded ${k}: the value does not appear in the source text.`); };
  if (typeof o.email === "string" && !(normEmail(o.email) && text.includes(o.email.toLowerCase()))) drop("email");
  if (typeof o.phone === "string") { const d = o.phone.replace(/\D/g, ""); if (!(normPhone(o.phone) && d.length >= 7 && digits.includes(d.replace(/^(44|0)/, "")))) drop("phone"); }
  for (const k of ["name", "company"]) if (typeof o[k] === "string" && !text.includes((o[k] as string).toLowerCase())) drop(k);
  return o;
}

export async function runAgent(db: Db, input: AgentRunInput): Promise<AgentRunResult> {
  const [agent] = await db.select().from(schema.agents).where(eq(schema.agents.key, input.agentKey));
  if (!agent) throw new Error(`Agent “${input.agentKey}” does not exist`);
  if (!agent.enabled) throw new Error(`Agent “${agent.name}” is disabled`);
  const spec = builtinFor(agent.role);
  if (!spec) throw new Error(`Agent role “${agent.role}” is not supported`);
  const st = await getSettings(db);
  const [enquiry] = input.enquiryId ? await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, input.enquiryId)) : [];
  const source = (input.text ?? enquiry?.description ?? "").slice(0, 20_000), task = (input.task ?? "").slice(0, 2000);
  const warnings = injectionSignals(source).map((w) => `Possible prompt injection in the source text: it ${w}.`);
  const tools = agent.allowedTools.filter((t) => AGENT_TOOLS[t] && spec.tools.includes(t) && (!input.allowTools || input.allowTools.includes(t)));
  const ctx: ToolContext = { db, mode: input.mode, actor: input.actor, agentKey: agent.key, runId: input.runId, nodeId: input.nodeId, enquiryId: input.enquiryId };
  const usage = { inputTokens: 0, outputTokens: 0, calls: 0 }, toolCalls: AgentRunResult["toolCalls"] = [];

  const builtIn = await spec.fallback({ db, task, text: source, enquiry });
  const finish = async (engine: AgentRunResult["engine"], output: Record<string, unknown>, model?: string): Promise<AgentRunResult> => {
    const result = { agent: agent.key, engine, model, output: { ...output, ...(warnings.length ? { injectionSuspected: true } : {}) }, toolCalls, tools, warnings, usage };
    await audit(db, input.actor, "agent.run", { type: "agent", id: agent.key }, { engine, model, mode: input.mode, runId: input.runId, enquiryId: input.enquiryId, tools: toolCalls.map((t) => `${t.tool}:${t.ok ? "ok" : "refused"}`), warnings: warnings.length, ...usage });
    return result;
  };

  let provider = input.provider;
  if (!provider) {
    if (!agent.integrationId || !st.ai.enabled || st.automation.killSwitch || input.mode === "simulation") return finish("built-in", builtIn);
    try { provider = await providerFor({ ...(await getIntegration(db, agent.integrationId)), config: { ...(await getIntegration(db, agent.integrationId)).config, ...(agent.model ? { model: agent.model } : {}) } }, { mock: { args: { enquiryId: input.enquiryId }, final: builtIn } }); }
    catch (e) { warnings.push(`Model unavailable (${(e as Error).message}); used built-in logic.`); return finish("built-in", builtIn); }
  }

  const system = `You are the “${agent.name}” agent of an internal lead automation platform.\n${agent.instructions || spec.instructions}\n\n${GUARD_PROMPT}\n\nWhen you have finished, reply with one JSON object only, in this shape: ${spec.outputHint}`;
  const turns: Turn[] = [{ role: "user", text: [task && `Task: ${task}`, input.enquiryId && `Enquiry id: ${input.enquiryId}`, source && fence("source text", source)].filter(Boolean).join("\n\n") || "Carry out your role." }];
  try {
    for (let n = 0; n < Math.max(1, Math.min(agent.maxSteps, 12)); n++) {
      const started = Date.now();
      let step;
      try { step = await provider.step({ system, turns, tools: toolSchemas(tools) }); }
      catch (e) { await recordUsage(db, { kind: "llm", provider: provider.name, integrationId: agent.integrationId, model: provider.model, agentKey: agent.key, runId: input.runId, ok: false, ms: Date.now() - started }); throw e; }
      usage.inputTokens += step.usage.input; usage.outputTokens += step.usage.output; usage.calls++;
      await recordUsage(db, { kind: "llm", provider: provider.name, integrationId: agent.integrationId, model: step.model ?? provider.model, agentKey: agent.key, runId: input.runId, inputTokens: step.usage.input, outputTokens: step.usage.output, ms: Date.now() - started });
      if (step.stop === "refusal") throw new Error("the model declined the request");
      if (step.stop === "max_tokens") throw new Error("the model's answer was cut off");
      if (step.stop === "tools") {
        turns.push({ role: "assistant", text: step.text, calls: step.calls, raw: step.raw });
        const results = [];
        for (const c of step.calls) {
          let output: string, isError = false;
          const t = tools.includes(c.name) ? AGENT_TOOLS[c.name] : undefined;
          if (!t) { output = `Tool “${String(c.name).slice(0, 60)}” is not permitted for this task.`; isError = true; }
          else {
            const p = t.schema.safeParse(c.input);
            if (!p.success) { output = `Invalid input: ${p.error.issues[0]?.path.join(".") || "input"} ${p.error.issues[0]?.message}`; isError = true; }
            else try { output = JSON.stringify(await t.run(ctx, p.data)).slice(0, 12_000); } catch (e) { output = (e as Error).message.slice(0, 300); isError = true; }
          }
          toolCalls.push({ tool: String(c.name).slice(0, 60), ok: !isError, note: isError ? output.slice(0, 200) : t!.kind });
          results.push({ id: c.id, name: c.name, output: isError ? output : fence(`result of ${c.name}`, output, 12_000), isError });
        }
        turns.push({ role: "tool", results });
        continue;
      }
      const parsed = spec.output.safeParse(firstJson(step.text));
      if (!parsed.success) throw new Error(`the answer did not match the required shape (${parsed.error.issues[0]?.path.join(".") || "root"}: ${parsed.error.issues[0]?.message})`);
      let out = clean(parsed.data) as Record<string, unknown>;
      out = ground(agent.role, out, source, warnings);
      // A model may refine the deterministic score, not replace it.
      if (agent.role === "lead_qualification" && typeof builtIn.score === "number" && typeof out.score === "number" && Math.abs(out.score - builtIn.score) > 15) {
        warnings.push(`Model score ${out.score} differed from the rule-based score ${builtIn.score} by more than 15; limited to the permitted range.`);
        out.score = Math.max(builtIn.score - 15, Math.min(builtIn.score + 15, out.score));
        out.qualified = (out.score as number) >= 60;
      }
      return finish("model", out, step.model ?? provider.model);
    }
    throw new Error(`no final answer after ${agent.maxSteps} steps`);
  } catch (e) {
    warnings.push(`Model result not used: ${(e as Error).message.slice(0, 200)}. Built-in logic answered instead.`);
    return finish("built-in", builtIn, provider.model);
  }
}
