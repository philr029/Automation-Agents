import { conditionSchema, definitionSchema, isTrigger, NODE_TYPES, nodeLabel, type WorkflowDefinition } from "./types";

export type Issue = { level: "error" | "warning"; nodeId?: string; message: string };

/**
 * Structural validation. A definition with any error cannot be published or run.
 * Pure: usable from the canvas (instant feedback), the server (before every publish and run) and tests.
 */
export function validateWorkflow(raw: unknown, known: { agents?: string[]; integrations?: string[] } = {}): { ok: boolean; issues: Issue[]; definition?: WorkflowDefinition } {
  const parsed = definitionSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, issues: parsed.error.issues.slice(0, 10).map((i) => ({ level: "error" as const, message: `${i.path.join(".") || "definition"}: ${i.message}` })) };
  const def = parsed.data, issues: Issue[] = [];
  const err = (message: string, nodeId?: string) => issues.push({ level: "error", message, nodeId });
  const warn = (message: string, nodeId?: string) => issues.push({ level: "warning", message, nodeId });

  const ids = new Set<string>();
  for (const n of def.nodes) {
    if (ids.has(n.id)) err(`Two steps share the id “${n.id}”.`, n.id);
    ids.add(n.id);
    if (!NODE_TYPES[n.type]) err(`Unknown step type “${n.type}”.`, n.id);
  }
  const triggers = def.nodes.filter((n) => isTrigger(n.type));
  if (triggers.length !== 1) err(triggers.length ? "A workflow can have only one trigger." : "Add a trigger: every workflow needs exactly one.");

  const out = new Map<string, { to: string; branch?: string }[]>(), incoming = new Map<string, number>();
  const seen = new Set<string>();
  for (const e of def.edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) { err(`A connection refers to a step that does not exist (${e.from} → ${e.to}).`); continue; }
    if (e.from === e.to) { err("A step cannot connect to itself.", e.from); continue; }
    const k = `${e.from}>${e.to}>${e.branch ?? ""}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.set(e.from, [...(out.get(e.from) ?? []), { to: e.to, branch: e.branch }]);
    incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);
  }

  for (const n of def.nodes) {
    const spec = NODE_TYPES[n.type];
    if (!spec) continue;
    const label = nodeLabel(n), edges = out.get(n.id) ?? [];
    if (isTrigger(n.type) && incoming.get(n.id)) err("Nothing can connect into a trigger.", n.id);
    for (const e of edges) {
      if (spec.branches && (!e.branch || !spec.branches.includes(e.branch))) err(`“${label}” connections must use one of its outputs: ${spec.branches.join(", ")}.`, n.id);
      if (!spec.branches && e.branch) err(`“${label}” has a single output; remove the branch label.`, n.id);
    }
    if (spec.branches) for (const b of spec.branches) if (!edges.some((e) => e.branch === b)) warn(`“${label}” has nothing connected to its “${b}” output; the run ends there.`, n.id);
    if (n.type === "condition") { const c = conditionSchema.safeParse(n.config.condition); if (!c.success) err(`“${label}” needs at least one complete rule.`, n.id); }
    if (n.type === "trigger.schedule") {
      const m = String(n.config.mode ?? "interval");
      if (m === "interval" && !(Number(n.config.everyMinutes) >= 5)) err("Interval schedules need an interval of at least 5 minutes.", n.id);
      if (m !== "interval" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(n.config.time ?? ""))) err("Daily and weekly schedules need a time as HH:MM (UTC).", n.id);
      if (m === "weekly" && !(Number(n.config.weekday) >= 0 && Number(n.config.weekday) <= 6)) err("Weekly schedules need a weekday from 0 (Sunday) to 6.", n.id);
    }
    if (n.type === "agent.run" && !n.config.agent) err(`“${label}” needs an agent.`, n.id);
    if (n.config.agent && known.agents && !known.agents.includes(String(n.config.agent))) err(`“${label}” refers to an agent that does not exist: ${String(n.config.agent)}.`, n.id);
    if ((n.type === "http.request" || n.type === "mcp.tool")) {
      if (!n.config.integration) err(`“${label}” needs an integration.`, n.id);
      else if (known.integrations && !known.integrations.includes(String(n.config.integration))) err(`“${label}” refers to an integration that does not exist: ${String(n.config.integration)}.`, n.id);
      if (n.type === "mcp.tool" && !n.config.tool) err(`“${label}” needs a tool name.`, n.id);
    }
    for (const f of spec.fields) if (f.kind === "json" && typeof n.config[f.key] === "string" && String(n.config[f.key]).trim()) {
      try { JSON.parse(String(n.config[f.key])); } catch { err(`“${label}”: ${f.label} is not valid JSON.`, n.id); }
    }
  }

  // Reachability and cycles from the trigger.
  if (triggers.length === 1) {
    const state = new Map<string, 1 | 2>();
    let cyclic = false;
    const visit = (id: string) => {
      if (state.get(id) === 1) { cyclic = true; return; }
      if (state.get(id) === 2) return;
      state.set(id, 1);
      for (const e of out.get(id) ?? []) visit(e.to);
      state.set(id, 2);
    };
    visit(triggers[0].id);
    if (cyclic) err("The workflow loops back on itself. Loops are not supported: each step runs at most once per run.");
    for (const n of def.nodes) if (!state.has(n.id)) warn(`“${nodeLabel(n)}” is not connected to the trigger and will never run.`, n.id);
    if (!(out.get(triggers[0].id) ?? []).length) warn("The trigger is not connected to any step.", triggers[0].id);
  }
  return { ok: !issues.some((i) => i.level === "error"), issues, definition: def };
}
