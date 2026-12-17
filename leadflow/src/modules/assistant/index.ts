/**
 * Lead Assistant: answers staff questions from application data.
 *
 *  - Every figure and record in an answer comes from a read-only look-up below, run with the asker's department scope.
 *    Links are built from those look-ups, never from a model's words.
 *  - With no approved model the built-in planner picks the look-ups from keywords and writes the answer itself.
 *  - With an approved model (Settings → assistant.integrationKey, AI switched on) the model picks the look-ups and words
 *    the answer. It receives references, statuses, dates and counts only — never names, emails, phone numbers or enquiry text —
 *    and an answer that cites nothing looked up, or mentions an enquiry that was not looked up, is discarded for the built-in one.
 *  - The assistant cannot change anything. A person may turn an answer into a proposal, which waits in the Approval Centre.
 */
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { type Db, schema } from "@/db/client";
import { ENQUIRY_STATUSES, EXCEPTION_STATUSES, type EnquiryStatus, type SessionUser } from "@/domain/types";
import { SLA_STATES, type SlaState } from "@/engine/sla";
import { listEnquiries } from "@/lib/queries";
import { filterByEnquiryScope, scopeFor, type Scope } from "@/lib/scope";
import { can } from "@/lib/session";
import { audit, getSettings } from "@/lib/store";
import { fmtLocal } from "@/lib/time";
import { GUARD_PROMPT, fence, sanitiseModelText } from "@/modules/agents/guard";
import { providerFor, type Provider, type Turn } from "@/modules/agents/providers";
import { getIntegration, recordUsage } from "@/modules/integrations/store";

const { enquiries, actions, sources, notifications } = schema;
export type Fact = { label: string; value: string; href?: string };
export type RecordLink = { label: string; href: string };
/** `model` is what a model may see (no personal data). `facts` and `records` are what the person sees. */
type ToolOut = { facts: Fact[]; records: RecordLink[]; model: unknown; say: string };
type Ctx = { db: Db; scope: Scope; user: SessionUser; tz: string; now: Date };
type Tool<S extends z.ZodType = z.ZodType> = { description: string; schema: S; run(ctx: Ctx, input: z.infer<S>): Promise<ToolOut> };
const tool = <S extends z.ZodType>(t: Tool<S>) => t as unknown as Tool;

const label = (s: string) => ENQUIRY_STATUSES[s as EnquiryStatus]?.label ?? s.replaceAll("_", " ");
const since = (ctx: Ctx, days: number) => new Date(ctx.now.getTime() - Math.min(365, Math.max(1, days)) * 86400_000);
const days = z.number().int().min(1).max(365).default(30);
const STATUS_KEYS = Object.keys(ENQUIRY_STATUSES) as [string, ...string[]];

export const ASSISTANT_TOOLS: Record<string, Tool> = {
  enquiry_lookup: tool({
    description: "Look up one enquiry by its reference number (the digits of ENQ-123): status, why, SLA state and whether a Dynamics lead is linked.",
    schema: z.object({ ref: z.number().int().min(1).max(100_000_000) }).strict(),
    async run(ctx, i) {
      const [e] = await ctx.db.select().from(enquiries).where(eq(enquiries.ref, i.ref));
      if (!e || (ctx.scope && !(e.department && ctx.scope.includes(e.department)))) return { facts: [], records: [], model: { found: false, ref: i.ref }, say: `I could not find ENQ-${i.ref}, or it belongs to a department you do not have access to.` };
      const sla = e.sla ? SLA_STATES[e.sla.state as SlaState]?.label : undefined, href = `/enquiries/${e.id}`;
      const facts: Fact[] = [
        { label: "Status", value: label(e.status), href }, { label: "Received", value: `${fmtLocal(e.submittedAt, ctx.tz)} UK time` },
        { label: "Dynamics lead", value: e.dynamicsLeadId ? "Linked" : "None linked" }, { label: "Follow-up tasks", value: String(e.dynamicsTaskIds.length) },
        ...(sla ? [{ label: "Service level", value: sla }] : []), ...(e.department ? [{ label: "Department", value: e.department }] : []),
        ...(e.resolvedAt ? [{ label: "Closed", value: `${fmtLocal(e.resolvedAt, ctx.tz)} (${(e.resolution ?? "").replaceAll("_", " ")})` }] : []),
      ];
      return { facts, records: [{ label: `ENQ-${e.ref}`, href }],
        model: { found: true, ref: e.ref, status: e.status, category: e.category, department: e.department, submittedAt: e.submittedAt, hasDynamicsLead: !!e.dynamicsLeadId, taskCount: e.dynamicsTaskIds.length, slaState: e.sla?.state, slaDueAt: e.sla?.dueAt, resolved: !!e.resolvedAt, recommendedAction: e.recommendation?.action },
        say: `ENQ-${e.ref} is “${label(e.status)}”. ${e.dynamicsLeadId ? "A Dynamics lead is linked" : "No Dynamics lead is linked"}${sla ? `; service level: ${sla.toLowerCase()}` : ""}.${e.recommendation?.summary ? " The page shows the recommended next step." : ""}` };
    },
  }),
  status_counts: tool({
    description: "Count enquiries received in the last N days by reconciliation status, with the number of open exceptions.",
    schema: z.object({ days }).strict(),
    async run(ctx, i) {
      const rows = await ctx.db.select({ s: enquiries.status, n: sql<number>`count(*)::int`, open: sql<number>`count(*) filter (where ${enquiries.resolvedAt} is null)::int` }).from(enquiries)
        .where(and(sql`${enquiries.resolution} is distinct from 'merged'`, sql`${enquiries.submittedAt} >= ${since(ctx, i.days)}`, ctx.scope ? (ctx.scope.length ? inArray(enquiries.department, ctx.scope) : sql`false`) : undefined)).groupBy(enquiries.status);
      const total = rows.reduce((a, r) => a + r.n, 0), exc = rows.filter((r) => (EXCEPTION_STATUSES as string[]).includes(r.s)).reduce((a, r) => a + r.open, 0);
      const facts: Fact[] = [{ label: `Enquiries in the last ${i.days} days`, value: String(total), href: `/enquiries?days=${i.days}` }, { label: "Open exceptions", value: String(exc), href: `/reconciliation?days=${i.days}` },
        ...rows.sort((a, b) => b.n - a.n).map((r) => ({ label: label(r.s), value: String(r.n), href: `/enquiries?days=${i.days}&status=${r.s}` }))];
      return { facts, records: [], model: { days: i.days, total, openExceptions: exc, byStatus: Object.fromEntries(rows.map((r) => [r.s, r.n])) }, say: `In the last ${i.days} days ${total} enquir${total === 1 ? "y was" : "ies were"} received; ${exc} ${exc === 1 ? "is an open exception" : "are open exceptions"}.` };
    },
  }),
  list_enquiries: tool({
    description: "List up to 10 open enquiries, newest first, optionally limited to one status and/or one SLA state (breached, at_risk, unknown, on_track).",
    schema: z.object({ status: z.enum(STATUS_KEYS).optional(), sla: z.enum(["breached", "at_risk", "unknown", "on_track"]).optional(), days }).strict(),
    async run(ctx, i) {
      const { rows, total } = await listEnquiries(ctx.db, { from: since(ctx, i.days), status: i.status ? [i.status] : undefined, sla: i.sla ? [i.sla] : undefined, unresolved: true, scope: ctx.scope, page: 1 }, 10);
      const what = [i.sla && SLA_STATES[i.sla as SlaState].label.toLowerCase(), i.status && `“${label(i.status)}”`].filter(Boolean).join(", ") || "open";
      const qs = new URLSearchParams({ days: String(i.days), ...(i.status ? { status: i.status } : {}), ...(i.sla ? { sla: i.sla } : {}) });
      return { facts: [{ label: `Open enquiries (${what})`, value: String(total), href: `/enquiries?${qs}` }], records: rows.map((r) => ({ label: `ENQ-${r.ref} · ${label(r.status)}`, href: `/enquiries/${r.id}` })),
        model: { total, shown: rows.map((r) => ({ ref: r.ref, status: r.status, submittedAt: r.submittedAt, slaState: r.sla?.state, department: r.department })) },
        say: total ? `${total} ${what} enquir${total === 1 ? "y" : "ies"} in the last ${i.days} days${total > rows.length ? `; the ${rows.length} most recent are listed` : ""}.` : `No ${what} enquiries in the last ${i.days} days.` };
    },
  }),
  sla_summary: tool({
    description: "Service-level position: how many enquiries are breached, at risk, on track, met, met late or cannot be measured.",
    schema: z.object({}).strict(),
    async run(ctx) {
      const rows = await ctx.db.select({ s: sql<string>`${enquiries.sla}->>'state'`, n: sql<number>`count(*)::int` }).from(enquiries)
        .where(and(sql`${enquiries.sla} is not null and ${enquiries.resolution} is distinct from 'merged'`, ctx.scope ? (ctx.scope.length ? inArray(enquiries.department, ctx.scope) : sql`false`) : undefined)).groupBy(sql`${enquiries.sla}->>'state'`);
      const n = (k: string) => rows.find((r) => r.s === k)?.n ?? 0, decided = n("met") + n("met_late") + n("breached");
      const facts: Fact[] = (["breached", "at_risk", "unknown", "on_track", "met", "met_late"] as SlaState[]).map((k) => ({ label: SLA_STATES[k].label, value: String(n(k)), href: `/enquiries?all=1&sla=${k}` }));
      if (decided) facts.push({ label: "Met on time (of those decided)", value: `${Math.round((n("met") / decided) * 100)}%` });
      return { facts, records: [], model: Object.fromEntries(rows.map((r) => [r.s, r.n])), say: `${n("breached")} breached, ${n("at_risk")} at risk and ${n("on_track")} on track.${n("unknown") ? ` ${n("unknown")} cannot be measured because Dynamics could not be read; they are not counted as met or breached.` : ""}` };
    },
  }),
  sources_health: tool({
    description: "Health of each source connection: whether it is working, failing or paused, and when it last succeeded.",
    schema: z.object({}).strict(),
    async run(ctx) {
      const rows = await ctx.db.select().from(sources).orderBy(sources.name), bad = rows.filter((s) => s.enabled && (s.status === "failed" || s.status === "degraded"));
      const facts: Fact[] = rows.map((s) => ({ label: `${s.name}${s.mode === "mock" ? " (mock)" : ""}`, value: !s.enabled ? "Disabled" : `${s.status}${s.lastSuccessAt ? ` · last success ${fmtLocal(s.lastSuccessAt, ctx.tz)}` : " · never succeeded"}`, href: "/monitoring" }));
      return { facts, records: [], model: rows.map((s) => ({ name: s.name, kind: s.kind, mode: s.mode, enabled: s.enabled, status: s.status, lastSuccessAt: s.lastSuccessAt, consecutiveFailures: s.consecutiveFailures })),
        say: bad.length ? `${bad.length} connection${bad.length > 1 ? "s are" : " is"} not healthy: ${bad.map((s) => s.name).join(", ")}. Figures that depend on ${bad.length > 1 ? "them" : "it"} are incomplete, not zero.` : "Every enabled connection reported healthy at its last attempt." };
    },
  }),
  pending_approvals: tool({
    description: "How many proposals are waiting for a person in the Approval Centre, by type, and how many approved actions failed.",
    schema: z.object({}).strict(),
    async run(ctx) {
      const all = await filterByEnquiryScope(ctx.db, ctx.scope, await ctx.db.select({ id: actions.id, type: actions.type, status: actions.status, enquiryId: actions.enquiryId }).from(actions).where(inArray(actions.status, ["pending", "failed"])).orderBy(desc(actions.createdAt)).limit(2000));
      const pending = all.filter((a) => a.status === "pending"), failed = all.filter((a) => a.status === "failed"), by: Record<string, number> = {};
      for (const a of pending) by[a.type] = (by[a.type] ?? 0) + 1;
      const [{ n: alerts }] = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.status, "open"), ctx.scope ? sql`(${notifications.department} is null or ${inArray(notifications.department, ctx.scope.length ? ctx.scope : [""])})` : undefined));
      return { facts: [{ label: "Waiting for a decision", value: String(pending.length), href: "/review" }, ...Object.entries(by).map(([k, v]) => ({ label: k.replaceAll("_", " "), value: String(v) })), { label: "Approved but failed", value: String(failed.length), href: "/review?tab=failed" }, { label: "Open alerts", value: String(alerts), href: "/notifications" }],
        records: [], model: { pending: pending.length, byType: by, failed: failed.length, openAlerts: alerts }, say: `${pending.length} proposal${pending.length === 1 ? " is" : "s are"} waiting for a decision${failed.length ? `, and ${failed.length} approved action${failed.length === 1 ? "" : "s"} failed` : ""}. There ${alerts === 1 ? "is 1 open alert" : `are ${alerts} open alerts`}.` };
    },
  }),
};

const STATUS_WORDS: [RegExp, string][] = [
  [/missing (lead|record)|leads? (that )?(are|is|were|went) missing|missing from dynamics|missed lead|not in dynamics|no lead/i, "missing_dynamics_record"], [/missing task|no (follow.?up )?task/i, "missing_dynamics_task"],
  [/unassigned|no owner/i, "unassigned_lead"], [/overdue/i, "overdue_follow_up"], [/manual review|needs? review/i, "requires_manual_review"],
  [/duplicate/i, "potential_duplicate_lead"], [/incomplete/i, "incomplete_information"], [/unavailable|could not be verified|unverified/i, "source_unavailable"],
  [/wrong(ly)? assign|incorrect assign/i, "incorrect_assignment"], [/sync(hronisation)? fail/i, "synchronisation_failure"],
];
/** The look-ups the built-in planner runs for a question. Deterministic: the same question always gives the same plan. */
export function plan(question: string): { tool: string; input: Record<string, unknown> }[] {
  const q = question.slice(0, 500), out: { tool: string; input: Record<string, unknown> }[] = [];
  const dm = q.match(/\b(?:last|past)\s+(\d{1,3})\s+days?\b/i), d = /\btoday\b/i.test(q) ? 1 : /\b(this|last|past) week\b/i.test(q) ? 7 : dm ? Math.min(365, Math.max(1, Number(dm[1]))) : 30;
  for (const m of [...q.matchAll(/\bENQ-?\s?(\d{1,9})\b/gi)].slice(0, 3)) out.push({ tool: "enquiry_lookup", input: { ref: Number(m[1]) } });
  if (out.length) return out;
  const status = STATUS_WORDS.find(([re]) => re.test(q))?.[1];
  const sla = /breach/i.test(q) ? "breached" : /at risk/i.test(q) ? "at_risk" : undefined;
  if (/\b(source|connection|connector|integration|mailbox|sync|failing|outage|down)\b/i.test(q) && !status) out.push({ tool: "sources_health", input: {} });
  if (/\b(approv\w*|pending|review queue|waiting|alerts?)\b/i.test(q)) out.push({ tool: "pending_approvals", input: {} });
  if (/\b(sla|service level|deadline|breach|at risk)\b/i.test(q) && !sla) out.push({ tool: "sla_summary", input: {} });
  if (status || sla) out.push({ tool: "list_enquiries", input: { ...(status ? { status } : {}), ...(sla ? { sla } : {}), days: d } });
  if (!out.length || /\b(how many|summary|overview|status|count|total|received)\b/i.test(q) && !status && !sla) out.push({ tool: "status_counts", input: { days: d } });
  return out.slice(0, 4);
}

export const ASSISTANT_HELP = "I can look up an enquiry (“what is happening with ENQ-42?”), count and list enquiries by status or service level (“which leads are missing this week?”, “what has breached?”), and report on connections, approvals and alerts. I answer only from what this system holds, and I cannot change anything.";
export type AssistantAnswer = { answer: string; engine: "built-in" | "model"; model?: string; facts: Fact[]; records: RecordLink[]; warnings: string[]; lookups: string[] };

async function runTools(ctx: Ctx, calls: { tool: string; input: unknown }[]) {
  const outs: (ToolOut & { tool: string })[] = [];
  for (const c of calls) {
    const t = ASSISTANT_TOOLS[c.tool], p = t?.schema.safeParse(c.input);
    if (t && p?.success) outs.push({ tool: c.tool, ...(await t.run(ctx, p.data)) });
  }
  return outs;
}
const merge = (outs: ToolOut[]) => ({ facts: outs.flatMap((o) => o.facts).slice(0, 40), records: [...new Map(outs.flatMap((o) => o.records).map((r) => [r.href, r])).values()].slice(0, 20) });

export async function ask(db: Db, user: SessionUser, question: string, opts: { now?: Date; provider?: Provider } = {}): Promise<AssistantAnswer> {
  const q = question.trim().slice(0, 500), st = await getSettings(db), now = opts.now ?? new Date();
  const ctx: Ctx = { db, scope: await scopeFor(db, user), user, tz: st.scheduling.timezone, now };
  const warnings: string[] = [];
  if (ctx.scope !== null) warnings.push(`Answers cover your department${ctx.scope.length === 1 ? "" : "s"} only (${ctx.scope.join(", ") || "none assigned"}).`);
  const failing = (await db.select({ name: sources.name }).from(sources).where(and(eq(sources.enabled, true), eq(sources.status, "failed")))).map((s) => s.name);
  if (failing.length) warnings.push(`Incomplete data: ${failing.join(", ")} ${failing.length > 1 ? "are" : "is"} failing, so counts may be missing enquiries. They are not zero.`);

  const builtIn = async (): Promise<AssistantAnswer> => {
    const outs = await runTools(ctx, plan(q).map((p) => ({ tool: p.tool, input: p.input }))), m = merge(outs);
    return { answer: outs.map((o) => o.say).join(" ") || ASSISTANT_HELP, engine: "built-in", ...m, warnings, lookups: outs.map((o) => o.tool) };
  };
  let result: AssistantAnswer | undefined, provider = opts.provider, integrationId: string | undefined;
  if (!provider && st.ai.enabled && st.assistant.integrationKey && !st.automation.killSwitch) {
    try { const i = await getIntegration(db, st.assistant.integrationKey); integrationId = i.id; provider = await providerFor(i); }
    catch (e) { warnings.push(`The configured model is unavailable (${(e as Error).message.slice(0, 120)}); the built-in assistant answered.`); }
  }
  if (provider) {
    try {
      const tools = Object.entries(ASSISTANT_TOOLS).map(([name, t]) => { const { $schema: _d, ...parameters } = z.toJSONSchema(t.schema) as Record<string, unknown>; void _d; return { name, description: t.description, parameters }; });
      const system = `You are the Lead Assistant of an internal lead reconciliation system. Answer the member of staff's question using only the results of the look-up tools; call at least one. Refer to enquiries by reference (ENQ-123). State counts exactly as returned. If the tools cannot answer, say so. Never invent records, figures or completed actions; you cannot change anything. Plain British English, at most 120 words, no markup.\n\n${GUARD_PROMPT}`;
      const turns: Turn[] = [{ role: "user", text: fence("question from a member of staff", q, 600) }], outs: (ToolOut & { tool: string })[] = [];
      for (let n = 0; n < 4 && !result; n++) {
        const started = Date.now(), step = await provider.step({ system, turns, tools, maxTokens: 700 });
        await recordUsage(db, { kind: "llm", provider: provider.name, integrationId, model: step.model ?? provider.model, agentKey: "lead-assistant", inputTokens: step.usage.input, outputTokens: step.usage.output, ms: Date.now() - started, ok: true });
        if (step.stop === "refusal" || step.stop === "max_tokens") throw new Error("the model did not complete an answer");
        if (step.stop === "tools") {
          const got = await runTools(ctx, step.calls.slice(0, 4).map((c) => ({ tool: c.name, input: c.input })));
          outs.push(...got);
          turns.push({ role: "assistant", text: step.text, calls: step.calls, raw: step.raw });
          turns.push({ role: "tool", results: step.calls.map((c) => { const o = got.find((g) => g.tool === c.name); return { id: c.id, name: c.name, output: o ? fence(`result of ${c.name}`, JSON.stringify(o.model), 8000) : "That look-up is not available or its input was invalid.", isError: !o }; }) });
          continue;
        }
        if (!outs.length) throw new Error("the model answered without looking anything up");
        const text = sanitiseModelText(step.text, 1200).trim(), m = merge(outs);
        const known = new Set(m.records.map((r) => r.label.match(/ENQ-(\d+)/)?.[1]).concat(outs.map((o) => String((o.model as { ref?: number })?.ref ?? ""))));
        const strange = [...text.matchAll(/ENQ-?\s?(\d+)/gi)].map((x) => x[1]).filter((r) => !known.has(r));
        if (!text || strange.length) throw new Error("the model's answer mentioned an enquiry that was not looked up");
        result = { answer: text, engine: "model", model: step.model ?? provider.model, ...m, warnings, lookups: outs.map((o) => o.tool) };
      }
      if (!result) throw new Error("no answer within the step limit");
    } catch (e) { warnings.push(`A model answer was not used (${(e as Error).message.slice(0, 160)}); the built-in assistant answered.`); }
  }
  result ??= await builtIn();
  await db.insert(schema.assistantMessages).values({ userId: user.id, question: q, answer: result.answer.slice(0, 4000), engine: result.engine, records: result.records, facts: result.facts, warnings: result.warnings, createdAt: now });
  await audit(db, user.email || user.id, "assistant.asked", null, { engine: result.engine, model: result.model, lookups: result.lookups, records: result.records.length }); // the question itself is not audited: it may name a customer
  return result;
}

/** Turn an assistant answer into a proposal a reviewer must approve. Uses the same queue, idempotency and staleness check as every other proposal. */
export async function proposeFollowUp(db: Db, user: SessionUser, ref: number): Promise<string> {
  if (!can(user, "review")) return "You need the reviewer role to propose an action.";
  const scope = await scopeFor(db, user);
  const [e] = await db.select().from(enquiries).where(and(eq(enquiries.ref, ref), isNull(enquiries.resolvedAt)));
  if (!e || (scope && !(e.department && scope.includes(e.department)))) return `ENQ-${ref} is not open, or is outside your department.`;
  const regardingId = e.dynamicsLeadId ?? e.dynamicsContactId;
  if (!regardingId) return `ENQ-${ref} has no Dynamics lead or contact yet, so a follow-up task has nothing to attach to. Use the recommendation on its page instead.`;
  const { basisOf } = await import("@/automation/engine");
  const [row] = await db.insert(actions).values({
    enquiryId: e.id, type: "create_task", status: "pending", basis: basisOf(e), dryRun: false,
    summary: `Create follow-up task — ENQ-${e.ref} · proposed from the Lead Assistant by ${user.email || user.id}`,
    payload: { subject: `Follow up enquiry ENQ-${e.ref}`, description: (e.description ?? "").slice(0, 1500), dueInHours: 24, priority: 1, regardingId, regardingType: e.dynamicsLeadId ? "lead" : "contact", proposedBy: "assistant" },
    idempotencyKey: `assistant:create_task:${e.id}`,
  }).onConflictDoNothing().returning({ id: actions.id });
  if (!row) return `A follow-up task has already been proposed for ENQ-${ref}.`;
  await audit(db, user.email || user.id, "assistant.proposed", { type: "action", id: row.id }, { type: "create_task", ref: e.ref });
  return `Proposed a follow-up task for ENQ-${ref}. It is waiting in the Approval Centre; nothing has been written to Dynamics.`;
}
