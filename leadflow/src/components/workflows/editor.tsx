"use client";

import { useCallback, useMemo, useRef, useState, useTransition, type DragEvent } from "react";
import { addEdge, Background, Controls, Handle, MarkerType, MiniMap, Position, ReactFlow, ReactFlowProvider, useEdgesState, useNodesState, useReactFlow, type Connection, type Edge, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AlertTriangle, CircleAlert, Save, Sparkles, Trash2 } from "lucide-react";
import { generateDraftAction, saveDraftAction } from "@/app/suite-actions";
import { isTrigger, NODE_TYPES, OPERATORS, type Condition, type FieldSpec, type WorkflowDefinition, type WorkflowNode } from "@/modules/workflows/types";
import { validateWorkflow } from "@/modules/workflows/validate";

type Options = { agents: { key: string; name: string; tools: string[] }[]; integrations: { key: string; name: string; kind: string; llm: boolean }[]; tools: { name: string; description: string; kind: string }[] };
type StepData = { type: string; name?: string; config: Record<string, unknown>; retry?: WorkflowNode["retry"]; problem?: "error" | "warning" };
type StepNode = Node<StepData, "step">;

const CATEGORY_TONE: Record<string, string> = { Trigger: "var(--chart-3)", Lead: "var(--chart-1)", Logic: "var(--chart-4)", CRM: "var(--chart-2)", Communication: "var(--chart-1)", Integration: "var(--ink-3)", "AI agent": "var(--accent)" };
const CATEGORIES = ["Trigger", "Lead", "Logic", "CRM", "Communication", "Integration", "AI agent"];

function Step({ data, selected }: NodeProps<StepNode>) {
  const spec = NODE_TYPES[data.type], branches = spec?.branches;
  return (
    <div className={`w-52 rounded-xl border bg-surface text-left shadow-sm ${selected ? "border-accent ring-2 ring-accent-soft" : data.problem === "error" ? "border-negative" : "border-line-strong"}`}>
      {!isTrigger(data.type) && <Handle type="target" position={Position.Left} />}
      <div className="flex items-center gap-1.5 rounded-t-xl px-2.5 pt-2 text-[10px] font-semibold tracking-wider uppercase" style={{ color: CATEGORY_TONE[spec?.category ?? ""] ?? "var(--ink-3)" }}>
        <span className="size-1.5 rounded-full" style={{ background: "currentColor" }} />{spec?.category ?? "Unknown"}
        {data.problem && <span className="ml-auto" title={data.problem === "error" ? "This step has an error" : "This step has a warning"}>{data.problem === "error" ? <CircleAlert className="size-3.5 text-negative" aria-label="Error" /> : <AlertTriangle className="size-3.5 text-warning" aria-label="Warning" />}</span>}
      </div>
      <div className="px-2.5 pb-2 text-sm font-medium text-ink">{data.name || spec?.label || data.type}{spec?.approval && <span className="mt-0.5 block text-[11px] font-normal text-ink-3">Needs approval</span>}</div>
      {branches ? (
        <div className="border-t border-line">
          {branches.map((b) => (<div key={b} className="relative px-2.5 py-1 text-right text-[11px] text-ink-2">{b}<Handle id={b} type="source" position={Position.Right} /></div>))}
        </div>
      ) : <Handle type="source" position={Position.Right} />}
    </div>
  );
}
const nodeTypes = { step: Step };

const toFlow = (d: WorkflowDefinition): { nodes: StepNode[]; edges: Edge[] } => ({
  nodes: d.nodes.map((n) => ({ id: n.id, type: "step", position: n.position, data: { type: n.type, name: n.name, config: n.config, retry: n.retry } })),
  edges: d.edges.map((e) => edgeOf(e.from, e.to, e.branch)),
});
const edgeOf = (from: string, to: string, branch?: string | null): Edge => ({ id: `${from}>${to}>${branch ?? ""}`, source: from, target: to, sourceHandle: branch ?? null, label: branch ?? undefined, markerEnd: { type: MarkerType.ArrowClosed } });
const fromFlow = (nodes: StepNode[], edges: Edge[]): WorkflowDefinition => ({
  nodes: nodes.map((n) => ({ id: n.id, type: n.data.type, ...(n.data.name ? { name: n.data.name } : {}), config: n.data.config, position: { x: Math.round(n.position.x), y: Math.round(n.position.y) }, ...(n.data.retry ? { retry: n.data.retry } : {}) })),
  edges: edges.map((e) => ({ from: e.source, to: e.target, ...(e.sourceHandle ? { branch: e.sourceHandle } : {}) })),
});

function ConditionEditor({ value, onChange, disabled }: { value: Condition; onChange: (c: Condition) => void; disabled: boolean }) {
  const set = (i: number, patch: Partial<Condition["rules"][number]>) => onChange({ ...value, rules: value.rules.map((r, n) => (n === i ? { ...r, ...patch } : r)) });
  return (
    <fieldset disabled={disabled} className="space-y-2">
      <select className="input" aria-label="Match" value={value.match} onChange={(e) => onChange({ ...value, match: e.target.value as Condition["match"] })}><option value="all">All rules must be true</option><option value="any">Any rule may be true</option></select>
      {value.rules.map((r, i) => (
        <div key={i} className="space-y-1 rounded-lg border border-line p-2">
          <input className="input" aria-label="Value to test" placeholder="steps.qualify.score" value={r.left} onChange={(e) => set(i, { left: e.target.value })} />
          <select className="input" aria-label="Comparison" value={r.op} onChange={(e) => set(i, { op: e.target.value as keyof typeof OPERATORS })}>{Object.entries(OPERATORS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          {!["exists", "not_exists", "is_true", "is_false"].includes(r.op) && <input className="input" aria-label="Compare with" placeholder="60" value={r.right} onChange={(e) => set(i, { right: e.target.value })} />}
          {value.rules.length > 1 && <button type="button" className="text-xs text-ink-3 underline" onClick={() => onChange({ ...value, rules: value.rules.filter((_, n) => n !== i) })}>Remove rule</button>}
        </div>
      ))}
      {value.rules.length < 12 && <button type="button" className="btn btn-sm" onClick={() => onChange({ ...value, rules: [...value.rules, { left: "", op: "eq", right: "" }] })}>Add rule</button>}
      <p className="text-xs text-ink-3">Use paths such as <code>enquiry.email</code>, <code>steps.&lt;step id&gt;.&lt;field&gt;</code> or <code>trigger.body.&lt;field&gt;</code>.</p>
    </fieldset>
  );
}

function FieldInput({ f, value, onChange, opts, disabled, agentKey }: { f: FieldSpec; value: unknown; onChange: (v: unknown) => void; opts: Options; disabled: boolean; agentKey?: string }) {
  const text = value == null ? "" : typeof value === "object" ? JSON.stringify(value, null, 2) : String(value);
  if (f.kind === "condition") return <ConditionEditor disabled={disabled} value={(value as Condition) ?? { match: "all", rules: [{ left: "", op: "eq", right: "" }] }} onChange={onChange} />;
  if (f.kind === "select") return <select className="input" disabled={disabled} value={text} onChange={(e) => onChange(e.target.value)}><option value="">Choose…</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</select>;
  if (f.kind === "agent") return <select className="input" disabled={disabled} value={text} onChange={(e) => onChange(e.target.value || undefined)}><option value="">None (built-in rules)</option>{opts.agents.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}</select>;
  if (f.kind === "integration") return <select className="input" disabled={disabled} value={text} onChange={(e) => onChange(e.target.value || undefined)}><option value="">Choose…</option>{opts.integrations.filter((i) => !i.llm).map((i) => <option key={i.key} value={i.key}>{i.name} ({i.kind})</option>)}</select>;
  if (f.kind === "tools") {
    const allowed = opts.agents.find((a) => a.key === agentKey)?.tools ?? [], chosen = Array.isArray(value) ? (value as string[]) : [];
    if (!agentKey) return <p className="text-xs text-ink-3">Choose an agent first.</p>;
    return (
      <div className="space-y-1">
        {allowed.map((t) => { const tool = opts.tools.find((x) => x.name === t); return (
          <label key={t} className="flex items-start gap-2 text-xs text-ink-2"><input type="checkbox" className="mt-0.5" disabled={disabled} checked={chosen.includes(t)} onChange={(e) => onChange(e.target.checked ? [...chosen, t] : chosen.filter((c) => c !== t))} />
            <span><span className="font-medium text-ink">{t}</span>{tool?.kind === "propose" && <span className="chip ml-1">proposes</span>}<span className="block">{tool?.description}</span></span></label>); })}
        {!allowed.length && <p className="text-xs text-ink-3">This agent has no tools enabled.</p>}
      </div>
    );
  }
  if (f.kind === "textarea" || f.kind === "json") return <textarea className={`input min-h-20 ${f.kind === "json" ? "font-mono text-xs" : ""}`} disabled={disabled} placeholder={f.placeholder} value={text} onChange={(e) => onChange(e.target.value)} />;
  return <input className="input" disabled={disabled} type={f.kind === "number" ? "number" : "text"} placeholder={f.placeholder} value={text} onChange={(e) => onChange(f.kind === "number" ? (e.target.value === "" ? undefined : Number(e.target.value)) : e.target.value)} />;
}

function Canvas({ workflowId, initial, name: initialName, description: initialDescription, canEdit, options }: { workflowId: string; initial: WorkflowDefinition; name: string; description: string; canEdit: boolean; options: Options }) {
  const start = useMemo(() => toFlow(initial), [initial]);
  const [nodes, setNodes, onNodesChange] = useNodesState<StepNode>(start.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(start.edges);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState(initialName), [description, setDescription] = useState(initialDescription);
  const [dirty, setDirty] = useState(false), [status, setStatus] = useState<string>(""), [pending, startTransition] = useTransition();
  const [prompt, setPrompt] = useState(""), [model, setModel] = useState(""), [genNotes, setGenNotes] = useState<string[]>([]);
  const wrapper = useRef<HTMLDivElement>(null);
  const { screenToFlowPosition, fitView } = useReactFlow();

  const definition = useMemo(() => fromFlow(nodes, edges), [nodes, edges]);
  const check = useMemo(() => validateWorkflow(definition, { agents: options.agents.map((a) => a.key), integrations: options.integrations.map((i) => i.key) }), [definition, options]);
  const shown = useMemo(() => nodes.map((n) => { const mine = check.issues.filter((i) => i.nodeId === n.id); const problem = mine.some((i) => i.level === "error") ? "error" as const : mine.length ? "warning" as const : undefined; return problem === n.data.problem ? n : { ...n, data: { ...n.data, problem } }; }), [nodes, check]);
  const selected = nodes.find((n) => n.id === selectedId);
  const touch = () => { setDirty(true); setStatus(""); };

  const addStep = useCallback((type: string, position?: { x: number; y: number }) => {
    if (!canEdit || !NODE_TYPES[type]) return;
    setNodes((ns) => {
      if (isTrigger(type)) return ns.map((n) => (isTrigger(n.data.type) ? { ...n, data: { ...n.data, type, config: {} } } : n)); // one trigger: choosing another replaces it
      const base = type.split(".").pop()!.replace(/[^a-z0-9]/gi, "_").toLowerCase();
      let id = base;
      for (let i = 2; ns.some((n) => n.id === id); i++) id = `${base}_${i}`;
      const last = ns.reduce((m, n) => Math.max(m, n.position.x), 0);
      setSelectedId(id);
      return [...ns.map((n) => (n.selected ? { ...n, selected: false } : n)), { id, type: "step", selected: true, position: position ?? { x: last + 250, y: 140 }, data: { type, config: type === "condition" ? { condition: { match: "all", rules: [{ left: "", op: "exists", right: "" }] } } : {} } }];
    });
    setDirty(true); setStatus("");
  }, [canEdit, setNodes]);

  const onDrop = (e: DragEvent) => { e.preventDefault(); const type = e.dataTransfer.getData("application/x-workflow-step"); if (type) addStep(type, screenToFlowPosition({ x: e.clientX - 100, y: e.clientY - 20 })); };
  const onConnect = (c: Connection) => { if (!canEdit || c.source === c.target) return; setEdges((es) => addEdge(edgeOf(c.source, c.target, c.sourceHandle), es.filter((e) => !(e.source === c.source && e.target === c.target && (e.sourceHandle ?? null) === (c.sourceHandle ?? null))))); touch(); };
  const patch = (id: string, data: Partial<StepData>) => { setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...data } } : n))); touch(); };
  const remove = (id: string) => { setNodes((ns) => ns.filter((n) => n.id !== id)); setEdges((es) => es.filter((e) => e.source !== id && e.target !== id)); setSelectedId(null); touch(); };

  const save = () => startTransition(async () => {
    try { const r = await saveDraftAction(workflowId, definition, { name, description }); setDirty(!r.ok); setStatus(r.ok ? (r.valid ? "Draft saved. It is valid and can be published." : "Draft saved. Fix the errors listed before publishing.") : `Not saved: ${r.issues[0]?.message ?? "invalid definition"}`); }
    catch (e) { setStatus(`Not saved: ${(e as Error).message}`); }
  });
  const generate = () => startTransition(async () => {
    try {
      const g = await generateDraftAction(prompt, model || undefined), f = toFlow(g.definition);
      setNodes(f.nodes); setEdges(f.edges); setSelectedId(null); setGenNotes(g.notes); setDirty(true);
      setStatus(`Replaced the canvas with a draft from the ${g.method === "ai" ? "AI model" : "built-in generator"}. Review it, then save.`);
      setTimeout(() => fitView({ padding: 0.2 }), 50);
    } catch (e) { setStatus(`Could not generate: ${(e as Error).message}`); }
  });

  const spec = selected ? NODE_TYPES[selected.data.type] : undefined;
  const errors = check.issues.filter((i) => i.level === "error"), warnings = check.issues.filter((i) => i.level === "warning");
  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-end gap-3 p-3">
        <label className="min-w-48 flex-1"><span className="label">Name</span><input className="input" disabled={!canEdit} value={name} maxLength={80} onChange={(e) => { setName(e.target.value); touch(); }} /></label>
        <label className="min-w-64 flex-[2]"><span className="label">Description</span><input className="input" disabled={!canEdit} value={description} maxLength={500} onChange={(e) => { setDescription(e.target.value); touch(); }} /></label>
        {canEdit && <button type="button" className="btn btn-primary" disabled={pending || !dirty} onClick={save}><Save className="size-4" aria-hidden />{pending ? "Working…" : dirty ? "Save draft" : "Saved"}</button>}
        <p role="status" className="w-full text-xs text-ink-2">{status || (dirty ? "Unsaved changes." : canEdit ? "Drag steps from the left onto the canvas, connect them from the dots on their right edge, and select a step to configure it." : "Read-only: only administrators can edit workflows.")}</p>
      </div>

      <div className="grid gap-3 lg:grid-cols-[13rem_minmax(0,1fr)_19rem]">
        <div className="card max-h-[620px] overflow-y-auto p-2" aria-label="Step palette">
          {CATEGORIES.map((cat) => (
            <div key={cat}>
              <div className="nav-group !px-1.5">{cat}</div>
              {Object.entries(NODE_TYPES).filter(([, s]) => s.category === cat).map(([type, s]) => (
                <button key={type} type="button" disabled={!canEdit} draggable={canEdit} title={s.description} onDragStart={(e) => { e.dataTransfer.setData("application/x-workflow-step", type); e.dataTransfer.effectAllowed = "move"; }} onClick={() => addStep(type)}
                  className="mb-1 block w-full cursor-grab rounded-lg border border-line bg-surface px-2 py-1.5 text-left text-xs text-ink hover:border-accent disabled:cursor-default disabled:opacity-60">{s.label}</button>
              ))}
            </div>
          ))}
        </div>

        <div ref={wrapper} className="card h-[620px] overflow-hidden" onDrop={onDrop} onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; }}>
          <ReactFlow nodes={shown} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.15, minZoom: 0.7, maxZoom: 1 }} minZoom={0.2} proOptions={{ hideAttribution: false }}
            nodesDraggable={canEdit} nodesConnectable={canEdit} elementsSelectable deleteKeyCode={canEdit ? ["Backspace", "Delete"] : null}
            onNodesChange={(c) => { onNodesChange(c); if (c.getByType("position").length || c.getByType("remove").length) touch(); }}
            onEdgesChange={(c) => { onEdgesChange(c); if (c.getByType("remove").length) touch(); }}
            onConnect={onConnect} onSelectionChange={({ nodes: sel }) => setSelectedId(sel[0]?.id ?? null)}
            onBeforeDelete={async ({ nodes: del, edges: delEdges }) => ({ nodes: del.filter((n) => !isTrigger((n.data as StepData).type)), edges: delEdges })}>
            <Background gap={20} /><Controls showInteractive={false} /><MiniMap pannable zoomable nodeColor={() => "var(--line-strong)"} maskColor="transparent" />
          </ReactFlow>
        </div>

        <div className="card max-h-[620px] space-y-3 overflow-y-auto p-3" aria-label="Step settings">
          {selected && spec ? (
            <>
              <div><h2 className="text-sm font-semibold text-ink">{spec.label}</h2><p className="mt-0.5 text-xs text-ink-2">{spec.description}</p><p className="mt-1 text-[11px] text-ink-3">Step id <code>{selected.id}</code> — later steps read its output as <code>steps.{selected.id}.…</code></p></div>
              {isTrigger(selected.data.type) && <label className="block"><span className="label">Trigger</span><select className="input" disabled={!canEdit} value={selected.data.type} onChange={(e) => patch(selected.id, { type: e.target.value, config: {} })}>{Object.entries(NODE_TYPES).filter(([t]) => isTrigger(t)).map(([t, s]) => <option key={t} value={t}>{s.label}</option>)}</select></label>}
              <label className="block"><span className="label">Display name (optional)</span><input className="input" disabled={!canEdit} value={selected.data.name ?? ""} maxLength={80} onChange={(e) => patch(selected.id, { name: e.target.value || undefined })} /></label>
              {spec.fields.map((f) => (
                <div key={f.key}><span className="label">{f.label}</span>
                  <FieldInput f={f} opts={options} disabled={!canEdit} agentKey={selected.data.config.agent as string | undefined} value={selected.data.config[f.key]} onChange={(v) => { const config = { ...selected.data.config }; if (v === undefined || v === "") delete config[f.key]; else config[f.key] = v; patch(selected.id, { config }); }} />
                  {f.help && <span className="mt-1 block text-xs text-ink-3">{f.help}</span>}</div>
              ))}
              {!isTrigger(selected.data.type) && (
                <fieldset disabled={!canEdit} className="grid grid-cols-2 gap-2 border-t border-line pt-3">
                  <legend className="label col-span-2">Retry on outage or throttling</legend>
                  <label><span className="label">Attempts</span><input className="input" type="number" min={1} max={8} placeholder="default" value={selected.data.retry?.max ?? ""} onChange={(e) => patch(selected.id, { retry: e.target.value ? { max: Math.min(8, Math.max(1, Number(e.target.value))), backoffSec: selected.data.retry?.backoffSec ?? 30 } : undefined })} /></label>
                  <label><span className="label">First delay (s)</span><input className="input" type="number" min={1} max={3600} placeholder="30" disabled={!selected.data.retry} value={selected.data.retry?.backoffSec ?? ""} onChange={(e) => selected.data.retry && patch(selected.id, { retry: { ...selected.data.retry, backoffSec: Math.min(3600, Math.max(1, Number(e.target.value) || 30)) } })} /></label>
                  <p className="col-span-2 text-xs text-ink-3">The delay doubles after each failed attempt. When attempts run out the run moves to the dead-letter queue.</p>
                </fieldset>
              )}
              {check.issues.filter((i) => i.nodeId === selected.id).map((i, n) => <p key={n} className={`text-xs ${i.level === "error" ? "text-negative" : "text-warning"}`}>{i.message}</p>)}
              {canEdit && !isTrigger(selected.data.type) && <button type="button" className="btn btn-sm" onClick={() => remove(selected.id)}><Trash2 className="size-3.5" aria-hidden />Remove step</button>}
            </>
          ) : (
            <>
              <h2 className="text-sm font-semibold text-ink">Checks</h2>
              {!errors.length && !warnings.length && <p className="text-xs text-positive">No problems found.</p>}
              <ul className="space-y-1.5 text-xs">{errors.map((i, n) => <li key={`e${n}`} className="text-negative">{i.message}</li>)}{warnings.map((i, n) => <li key={`w${n}`} className="text-warning">{i.message}</li>)}</ul>
              {canEdit && (
                <div className="space-y-2 border-t border-line pt-3">
                  <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink"><Sparkles className="size-4 text-accent" aria-hidden />Describe it instead</h2>
                  <textarea className="input min-h-24" maxLength={2000} placeholder="When a new lead arrives from Leadpages, check for duplicates, score it, and if qualified create a Dynamics lead and a follow-up task, then email the sales team." value={prompt} onChange={(e) => setPrompt(e.target.value)} />
                  <select className="input" aria-label="Generator" value={model} onChange={(e) => setModel(e.target.value)}><option value="">Built-in generator (no AI, nothing leaves the suite)</option>{options.integrations.filter((i) => i.llm).map((i) => <option key={i.key} value={i.key}>AI model: {i.name}</option>)}</select>
                  <button type="button" className="btn btn-sm" disabled={pending || prompt.trim().length < 5} onClick={generate}>Generate draft (replaces the canvas)</button>
                  {genNotes.map((n, i) => <p key={i} className="text-xs text-ink-2">{n}</p>)}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function WorkflowEditor(props: Parameters<typeof Canvas>[0]) {
  return <ReactFlowProvider><Canvas {...props} /></ReactFlowProvider>;
}
