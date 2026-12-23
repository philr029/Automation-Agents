"use client";
import { ArrowDown, ArrowUp, FlaskConical, MoreHorizontal, Pencil, Plus, ScrollText, Trash2, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { ApiError, api, useGet, useRefresh, useSend } from "@/lib/api";
import { ago, plural, time, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useParam } from "@/lib/params";
import { DeleteDialog } from "../record-form";
import { Button, Dialog, Empty, Field, IconButton, Input, Load, Menu, Notice, Region, Select, Status, Table, Textarea, useToast } from "../ui";
import { Switch, useCatalogue, type Catalogue } from "./shared";

interface Condition { field: string; op: string; value: string }
interface Action { kind: string; text: string }
interface Workflow { id: string; name: string; description: string | null; trigger: string; conditions: Condition[]; actions: Action[]; enabled: boolean; runs: number; last_run_at: string | null }
interface Step { check?: string; found?: unknown; action?: string; text?: string; passed: boolean }
const FIELDS: Record<string, string> = { title: "Title", vendor: "Vendor", severity: "Severity", known_exploited: "Known exploited", source: "Source", matches_inventory: "Matches my software", matches_watchlist: "Matches my watchlist", confidence: "Confidence", rule_id: "Detection rule", kind: "Job" };
const OPS = [{ value: "is", label: "is" }, { value: "is_not", label: "is not" }, { value: "contains", label: "contains" }], YES = [{ value: "true", label: "Yes" }, { value: "false", label: "No" }];
type Options = { value: string; label: string }[];
const choice = (v: string[]) => v.map((x) => ({ value: x, label: words(x) }));
function optionsFor(field: string, cat: Catalogue): Options | null {
  if (["known_exploited", "matches_inventory", "matches_watchlist"].includes(field)) return YES;
  if (field === "severity") return choice(["critical", "high", "medium", "low", "info"]); if (field === "confidence") return choice(["high", "medium", "low"]);
  if (field === "source") return [{ value: "cisa_kev", label: "CISA KEV" }, { value: "nvd", label: "NVD" }, { value: "msrc", label: "Microsoft MSRC" }, { value: "ncsc", label: "UK NCSC" }];
  return field === "kind" ? cat.jobs.map((j) => ({ value: j.kind, label: j.name })) : null;
}
const show = (c: Condition, cat: Catalogue) => `${FIELDS[c.field] ?? c.field} ${c.op.replace("_", " ")} ${c.op === "contains" ? `“${c.value}”` : optionsFor(c.field, cat)?.find((o) => o.value === c.value)?.label ?? `“${c.value}”`}`;
const PATHS = ["/workflows"];
const send = (w: Omit<Workflow, "id" | "runs" | "last_run_at">) => ({ name: w.name, description: w.description || null, trigger: w.trigger, conditions: w.conditions.map(({ field, op, value }) => ({ field, op, value })), actions: w.actions.map(({ kind, text }) => ({ kind, text: text ?? "" })), enabled: w.enabled });

export function Workflows() {
  const [open, setOpen] = useParam("workflow"), [fresh, setFresh] = useParam("new"), q = useGet<{ items: Workflow[] }>("/workflows"), cat = useCatalogue(), can = useCan("automation.manage"), toast = useToast(), [drop, setDrop] = useState<Workflow | null>(null), [log, setLog] = useState<Workflow | null>(null), [test, setTest] = useState<Workflow | null>(null);
  const toggle = useSend<Workflow, Workflow>("PUT", (w) => `/workflows/${w.id}`, { refresh: PATHS, body: send, onSuccess: (w) => toast(`${w.name} is ${w.enabled ? "on" : "off"}`) });
  if (!cat.data || !q.data) return <Load q={cat.data ? q : cat}>{() => null}</Load>;
  const current = q.data.items.find((w) => w.id === open);
  if (can && (fresh === "1" || current)) return <Builder key={current?.id ?? "new"} w={current ?? null} cat={cat.data} onSaved={(id) => { if (fresh) { const u = new URLSearchParams(window.location.search); u.delete("new"); u.set("workflow", id); window.history.replaceState(null, "", `?${u}`); } }} onClose={() => (fresh ? setFresh(null) : setOpen(null))} />;
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3"><p className="max-w-[68ch] text-ink-2">When something happens in BLACKFORGE and your conditions match, a workflow can create a task, notify you or save an advisory. Those are the only actions it has.</p>{can && <Button kind="primary" icon={Plus} onClick={() => setFresh("1")}>New workflow</Button>}</div>
      {open && !current && <Notice tone="warn" title="That workflow no longer exists" />}
      <Table label="Workflows" rows={q.data.items} cols={[
        { key: "name", label: "Workflow", render: (w) => <>{w.name}<span className="mt-0.5 block max-w-[64ch] text-cap font-normal text-ink-2">When: {cat.data!.triggers[w.trigger]?.name ?? w.trigger}. {w.conditions.length ? `If: ${w.conditions.map((c) => show(c, cat.data!)).join(", and ")}. ` : "Every time. "}Then: {w.actions.map((a) => cat.data!.actions[a.kind]?.name.toLowerCase() ?? a.kind).join(", ")}.</span></> },
        { key: "runs", label: "Runs", hide: "sm", render: (w) => <>{plural(w.runs, "run")}<span className="block text-cap text-ink-3">{w.last_run_at ? ago(w.last_run_at) : "Never run"}</span></> },
        { key: "enabled", label: "On", render: (w) => can ? <Switch label={`${w.name} enabled`} checked={toggle.isPending && toggle.variables.id === w.id ? toggle.variables.enabled : w.enabled} disabled={toggle.isPending} onChange={(enabled) => toggle.mutate({ ...w, enabled }, { onError: (e) => toast(e.message, "crit") })} /> : w.enabled ? "On" : "Off" },
        { key: "menu", label: "Actions", num: true, render: (w) => <span className="inline-flex items-center">{can && <span className="max-sm:hidden"><Button small kind="quiet" aria-label={`Edit ${w.name}`} onClick={() => setOpen(w.id)}>Edit</Button></span>}<Menu trigger={<IconButton icon={MoreHorizontal} label={`Actions for ${w.name}`} />} items={[can && { label: "Edit workflow", icon: Pencil, onSelect: () => setOpen(w.id) }, { label: "Test without acting", icon: FlaskConical, onSelect: () => setTest(w) }, { label: "Run log", icon: ScrollText, onSelect: () => setLog(w) }, can && { label: "Delete workflow", icon: Trash2, danger: true, onSelect: () => setDrop(w) }]} /></span> },
      ]} empty={<Empty title="No workflows">Build one to be told when, for example, a known exploited vulnerability names software you run.</Empty>} />
      {drop && <DeleteDialog open onClose={() => setDrop(null)} path={`/workflows/${drop.id}`} what="workflow" refresh={PATHS}><p>“{drop.name}” and its run log will be deleted. Tasks, notifications and saved advisories it created stay.</p></DeleteDialog>}
      {log && <Dialog open wide onClose={() => setLog(null)} title={`Run log: ${log.name}`}><RunLog w={log} cat={cat.data} /></Dialog>}
      {test && <Dialog open wide onClose={() => setTest(null)} title={`Test: ${test.name}`} description="Checks sample values against the conditions. Nothing is created, sent or saved."><DryRun w={test} cat={cat.data} /></Dialog>}
    </>
  );
}

const Stage = ({ word, title, children, last }: { word: string; title: string; children: ReactNode; last?: boolean }) => <section aria-label={title} className="grid grid-cols-[52px_minmax(0,1fr)] gap-x-3"><div className="flex flex-col items-center" aria-hidden><span className="grid h-7 w-full place-items-center rounded-md border border-line-strong bg-raised text-label font-semibold">{word}</span>{!last && <span className="my-1.5 w-px flex-1 bg-line-strong" />}</div><div className={last ? "" : "pb-8"}><h2 className="mb-3 flex min-h-7 items-center text-head">{title}</h2>{children}</div></section>;
let nextKey = 0; const keyed = <X,>(x: X) => ({ ...x, key: ++nextKey });
function Builder({ w, cat, onClose, onSaved }: { w: Workflow | null; cat: Catalogue; onClose: () => void; onSaved: (id: string) => void }) {
  const first = Object.keys(cat.triggers)[0], refresh = useRefresh(), toast = useToast(), formId = useId();
  const [saved, setSaved] = useState(w), [name, setName] = useState(w?.name ?? ""), [description, setDescription] = useState(w?.description ?? ""), [trigger, setTrigger] = useState(w?.trigger ?? first), [enabled, setEnabled] = useState(w?.enabled ?? false);
  const [conditions, setConditions] = useState(() => (w?.conditions ?? []).map(keyed)), [actions, setActions] = useState(() => (w?.actions ?? [{ kind: "notify", text: "{title}" }]).map(keyed)), [error, setError] = useState<ApiError | null>(null), [busy, setBusy] = useState(false), [tried, setTried] = useState(false), [leaving, setLeaving] = useState(false);
  const draft = { name: name.trim(), description: description.trim(), trigger, conditions, actions, enabled }, dirty = !saved || JSON.stringify(send(draft)) !== JSON.stringify(send(saved)), fields = cat.triggers[trigger].fields;
  const allowed = Object.entries(cat.actions).filter(([k]) => k !== "save_advisory" || trigger === "advisory.new"), blank = (f: string): Condition => ({ field: f, op: "is", value: optionsFor(f, cat)?.[0].value ?? "" });
  const lostC = conditions.filter((c) => !fields.includes(c.field)), lostA = actions.filter((a) => !allowed.some(([k]) => k === a.kind)), bad = !draft.name || conditions.some((c) => !c.value.trim()) || !actions.length || lostC.length > 0 || lostA.length > 0;
  const put = (key: number, x: Partial<Condition>) => setConditions((l) => l.map((c) => (c.key === key ? { ...c, ...x } : c))), act = (key: number, x: Partial<Action>) => setActions((l) => l.map((a) => (a.key === key ? { ...a, ...x } : a)));
  const move = (i: number, d: number) => setActions((l) => { const n = [...l]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; });
  async function save() {
    setTried(true); if (bad) return; setBusy(true); setError(null);
    try { const r = await api<Workflow>(saved ? `/workflows/${saved.id}` : "/workflows", { method: saved ? "PUT" : "POST", body: send(draft) }); setSaved({ ...r, runs: saved?.runs ?? 0, last_run_at: saved?.last_run_at ?? null }); await refresh(...PATHS); onSaved(r.id); toast(enabled ? "Workflow saved and on" : "Workflow saved. It is off until you turn it on.", enabled ? "good" : "cyan"); } catch (e) { setError(e as ApiError); } finally { setBusy(false); }
  }
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4"><div className="flex items-center gap-3"><Button kind="quiet" className="-ml-3" onClick={() => (dirty && (saved || name || conditions.length) ? setLeaving(true) : onClose())}>← All workflows</Button><Status tone={dirty ? "warn" : "good"}>{dirty ? "Not saved" : "Saved"}</Status></div><div className="flex items-center gap-4"><span className="flex items-center gap-3 text-label"><span aria-hidden>{enabled ? "On" : "Off"}</span><Switch label="Workflow is on" checked={enabled} onChange={setEnabled} /></span><Button kind="primary" type="submit" form={formId} busy={busy} disabled={!dirty}>Save workflow</Button></div></div>
      <div className="grid gap-x-12 gap-y-8 xl:grid-cols-[minmax(0,1fr)_400px]">
        <form id={formId} noValidate onSubmit={(e) => { e.preventDefault(); void save(); }} className="min-w-0">
          {error && <Notice tone="crit" title="The workflow was not saved">{error.message}</Notice>}
          <div className="mb-8 grid gap-4"><Field label="Name" required error={tried && !draft.name ? "Give this workflow a name." : undefined}>{(p) => <Input {...p} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />}</Field><Field label="Description">{(p) => <Textarea {...p} rows={2} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field></div>
          <Stage word="When" title="This happens"><Select aria-label="Trigger" className="max-w-md" value={trigger} onChange={(e) => setTrigger(e.target.value)} options={Object.entries(cat.triggers).map(([value, t]) => ({ value, label: t.name }))} /><p className="mt-1.5 text-cap text-ink-3">Demonstration alerts do not trigger workflows.</p></Stage>
          <Stage word="If" title={conditions.length ? "All of these are true" : "No conditions"}>
            {conditions.length ? <ul className="space-y-3">{conditions.map((c, i) => { const opts = c.op === "contains" ? null : optionsFor(c.field, cat), lost = !fields.includes(c.field), empty = tried && !c.value.trim(); return (
              <li key={c.key} className="border-b border-line pb-3"><div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1.2fr)_120px_minmax(0,1.4fr)_auto]">
                <Select aria-label={`Condition ${i + 1} field`} className="max-sm:col-start-1" value={c.field} onChange={(e) => put(c.key, blank(e.target.value))} options={[...fields, ...(lost ? [c.field] : [])].map((f) => ({ value: f, label: FIELDS[f] ?? words(f) }))} />
                <Select aria-label={`Condition ${i + 1} comparison`} className="max-sm:col-start-1" value={c.op} onChange={(e) => { const o = optionsFor(c.field, cat); put(c.key, { op: e.target.value, ...(o && e.target.value !== "contains" && !o.some((x) => x.value === c.value) ? { value: o[0].value } : {}) }); }} options={OPS} />
                {opts ? <Select aria-label={`Condition ${i + 1} value`} className="max-sm:col-start-1" value={c.value} onChange={(e) => put(c.key, { value: e.target.value })} options={opts.some((o) => o.value === c.value) ? opts : [{ value: c.value, label: c.value || "Choose a value" }, ...opts]} /> : <Input aria-label={`Condition ${i + 1} value`} aria-invalid={empty || undefined} placeholder="Value" className="max-sm:col-start-1" maxLength={200} value={c.value} onChange={(e) => put(c.key, { value: e.target.value })} />}
                <IconButton icon={X} label={`Remove condition ${i + 1}`} className="max-sm:col-start-2 max-sm:row-start-1" onClick={() => setConditions((l) => l.filter((x) => x.key !== c.key))} />
              </div>{lost && <p className="mt-1.5 text-cap text-crit">{FIELDS[c.field] ?? c.field} is not available for this trigger. Choose another field or remove it.</p>}{empty && <p className="mt-1.5 text-cap text-crit">Enter a value to compare with.</p>}</li>); })}</ul> : <p className="mb-3 text-label text-ink-2">This runs every time the trigger happens. Add a condition to be more selective.</p>}
            {conditions.length < 10 && <Button small icon={Plus} className="mt-3" onClick={() => setConditions((l) => [...l, keyed(blank(fields.find((f) => !l.some((c) => c.field === f)) ?? fields[0]))])}>Add condition</Button>}
          </Stage>
          <Stage word="Then" title="Do these in order" last>
            <ol className="space-y-3">{actions.map((a, i) => { const lost = lostA.includes(a), text = cat.actions[a.kind]?.params.length > 0; return (
              <li key={a.key} className="border-b border-line pb-3"><div className="flex items-start gap-2"><div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2"><Select aria-label={`Action ${i + 1}`} value={a.kind} onChange={(e) => act(a.key, { kind: e.target.value, text: cat.actions[e.target.value].params.length ? a.text || "{title}" : "" })} options={[...allowed, ...(lost ? [[a.kind, cat.actions[a.kind]] as [string, { name: string }]] : [])].map(([value, x]) => ({ value, label: x.name }))} />
                {text && <Input aria-label={a.kind === "create_task" ? `Task title for action ${i + 1}` : `Message for action ${i + 1}`} maxLength={300} value={a.text} onChange={(e) => act(a.key, { text: e.target.value })} placeholder="{title}" />}</div>
                <div className="flex shrink-0 max-sm:flex-col"><IconButton icon={ArrowUp} label={`Move action ${i + 1} up`} disabled={!i} onClick={() => move(i, -1)} /><IconButton icon={ArrowDown} label={`Move action ${i + 1} down`} disabled={i === actions.length - 1} onClick={() => move(i, 1)} /><IconButton icon={X} label={`Remove action ${i + 1}`} disabled={actions.length === 1} onClick={() => setActions((l) => l.filter((x) => x.key !== a.key))} /></div></div>
                {lost && <p className="mt-1.5 text-cap text-crit">Only the advisory trigger can save an advisory. Choose another action.</p>}{text && a.text && !a.text.includes("{title}") && <p className="mt-1.5 text-cap text-ink-3">Every run will use exactly this text. Add {"{title}"} to include what triggered it.</p>}</li>); })}</ol>
            <div className="mt-3 flex flex-wrap items-center gap-3">{actions.length < 5 && <Button small icon={Plus} onClick={() => setActions((l) => [...l, keyed({ kind: allowed.find(([k]) => !l.some((a) => a.kind === k))?.[0] ?? "notify", text: "{title}" })].map((a) => (cat.actions[a.kind].params.length ? a : { ...a, text: "" })))}>Add action</Button>}<p className="text-cap text-ink-3">{"{title}"} is replaced with the title of the advisory, alert or job.</p></div>
          </Stage>
        </form>
        <aside className="min-w-0">
          <Region title="Test without acting" note="Checks sample values against the conditions. Nothing is created, sent or saved.">{!saved ? <p className="text-ink-3">Save the workflow to test it. It can stay off.</p> : dirty ? <p className="text-ink-3">Save your changes to test them.</p> : <DryRun key={JSON.stringify(send(saved))} w={saved} cat={cat} narrow />}</Region>
          {saved && <Region title="Run log"><RunLog w={saved} cat={cat} /></Region>}
        </aside>
      </div>
      <Dialog open={leaving} onClose={() => setLeaving(false)} title="Leave without saving?" footer={<><Button onClick={() => setLeaving(false)}>Keep editing</Button><Button kind="danger" onClick={onClose}>Discard changes</Button></>}><p className="text-ink-2">Your changes to this workflow have not been saved.</p></Dialog>
    </>
  );
}
function DryRun({ w, cat, narrow }: { w: Workflow; cat: Catalogue; narrow?: boolean }) {
  const fields = [...new Set(["title", ...cat.triggers[w.trigger].fields])], want = (f: string) => w.conditions.find((c) => c.field === f && c.op !== "is_not")?.value;
  const [v, set] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f, want(f) ?? (f === "title" ? "Example title for testing" : ["known_exploited", "matches_inventory", "matches_watchlist"].includes(f) ? "false" : optionsFor(f, cat)?.[0].value ?? "")])));
  const m = useSend<{ would_run: boolean; steps: Step[]; actions: { name: string; text: string }[] }, void>("POST", `/workflows/${w.id}/test`, { body: () => ({ context: v }) }), change = (f: string, x: string) => { set({ ...v, [f]: x }); m.reset(); };
  return (
    <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="space-y-4">
      <div className={narrow ? "grid gap-3 sm:grid-cols-2" : "grid gap-3 sm:grid-cols-3"}>{fields.map((f) => { const o = optionsFor(f, cat); return <Field key={f} label={FIELDS[f] ?? words(f)} required className={f === "title" ? "sm:col-span-full" : ""}>{({ required: _, ...p }) => o ? <Select {...p} value={v[f]} onChange={(e) => change(f, e.target.value)} options={o.some((x) => x.value === v[f]) ? o : [{ value: v[f], label: v[f] || "Empty" }, ...o]} /> : <Input {...p} maxLength={300} value={v[f]} onChange={(e) => change(f, e.target.value)} />}</Field>; })}</div>
      <Button type="submit" icon={FlaskConical} busy={m.isPending}>Test with these values</Button>
      <div role="status">{m.error && <Notice tone="crit">{m.error.message}</Notice>}{m.data && <Notice tone={m.data.would_run ? "good" : "warn"} title={m.data.would_run ? "These values match, so it would run" : "These values do not match, so it would not run"}><Steps steps={m.data.steps} cat={cat} />{m.data.actions.length > 0 && <><p className="mt-2 font-medium text-ink">It would</p><ul>{m.data.actions.map((a, i) => <li key={i} className="[overflow-wrap:anywhere]">{a.name}{a.name.startsWith("Save") ? "" : `: ${a.text}`}</li>)}</ul></>}{!w.enabled && m.data.would_run && <p className="mt-2">The workflow is off, so it will not run for real until you turn it on.</p>}</Notice>}</div>
    </form>
  );
}
const FIELD = new RegExp(`^(${Object.keys(FIELDS).join("|")}) (.*)$`);
function Steps({ steps, cat }: { steps: Step[]; cat: Catalogue }) {
  if (!steps.length) return <p>No conditions to check.</p>;
  return <ul className="space-y-1.5">{steps.map((s, i) => { const f = s.check ? FIELD.exec(s.check) : null; return <li key={i} className="flex gap-2"><span className="shrink-0"><Status tone={s.passed ? "good" : "crit"}>{s.check ? (s.passed ? "Match" : "No match") : s.passed ? "Done" : "Failed"}</Status></span><span className="min-w-0 [overflow-wrap:anywhere]">{s.check ? <>{f ? `${FIELDS[f[1]]} ${f[2]}` : s.check}{!s.passed && <span className="text-ink-3">, found {s.found == null || s.found === "" ? "nothing" : String(s.found)}</span>}</> : <>{s.action === "error" ? `Stopped by an error (${s.text})` : s.action}{s.action !== "error" && s.text && s.action !== cat.actions.save_advisory?.name && `: ${s.text}`}</>}</span></li>; })}</ul>;
}
function RunLog({ w, cat }: { w: Workflow; cat: Catalogue }) {
  const q = useGet<{ items: { id: string; status: string; context: Record<string, unknown>; steps: Step[]; created_at: string }[] }>(`/workflows/${w.id}/runs`);
  return <Load q={q} rows={3}>{(d) => d.items.length ? <><p className="mb-1 text-cap text-ink-3">The last {d.items.length === 1 ? "run" : `${d.items.length} runs`}. Only matches are recorded.</p><ul>{d.items.map((r) => <li key={r.id} className="border-b border-line"><details><summary className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 py-2"><Status value={r.status} /><span className="min-w-0 flex-1 truncate text-label">{String(r.context.title ?? "")}</span><span className="text-cap text-ink-3">{time(r.created_at)}</span></summary><div className="pb-3 text-label text-ink-2"><Steps steps={r.steps} cat={cat} /></div></details></li>)}</ul></> : <p className="text-ink-3">This has not run yet. Only events that match every condition are recorded.</p>}</Load>;
}
