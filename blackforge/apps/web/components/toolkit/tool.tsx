"use client";
import { categories, getToolMeta } from "@blackforge/toolkit/meta";
import type { Field as TF, FieldValue, ToolResult, Values } from "@blackforge/toolkit/types";
import { Download, Eraser, Play, Star, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, saveAs, useGet, useSend } from "@/lib/api";
import { bytes, cx } from "@/lib/format";
import { Button, CopyButton, Field, Input, Notice, Page, Region, Select, Textarea, Toggle } from "../ui";
import { Blocks, asText } from "./blocks";
import { runTool, type RunError } from "./run";

const defaults = (fields: TF[]): Values => Object.fromEntries(fields.map((f) => [f.id, "default" in f && f.default !== undefined ? f.default : f.type === "file" || f.type === "number" ? null : ""]));
export function ToolPage({ slug }: { slug: string }) {
  const m = getToolMeta(slug)!;
  const [v, setV] = useState<Values>(() => defaults(m.fields)), [r, setR] = useState<ToolResult | null>(null), [err, setErr] = useState<RunError | null>(null), [busy, setBusy] = useState(false), [touched, setTouched] = useState(false);
  const job = useRef<{ cancel: () => void } | null>(null), seq = useRef(0), logged = useRef(false);
  const mine = useGet<{ favourites: string[] }>("/tools"), starred = mine.data?.favourites.includes(slug) ?? false;
  const star = useSend("PUT", `/tools/favourites/${slug}`, { refresh: ["/tools"] }), unstar = useSend("DELETE", `/tools/favourites/${slug}`, { refresh: ["/tools"] });
  const run = useCallback(async (values: Values, quiet = false) => {
    job.current?.cancel(); const n = ++seq.current; setBusy(true);
    const j = runTool(slug, values, m.timeoutMs); job.current = j;
    try { const x = await j.promise; if (n !== seq.current) return; setR(x); setErr(null); if (!logged.current) { logged.current = true; void api("/tools/used", { method: "POST", body: { slug } }).catch(() => {}); } }
    catch (e) { if (n !== seq.current) return; const x = e as RunError; setR(null); setErr(quiet && /^(Fill in|Choose a file)/.test(x.message) ? null : x); }
    finally { if (n === seq.current) setBusy(false); }
  }, [slug, m.timeoutMs]);
  useEffect(() => { if (!m.live || !touched) return; const t = setTimeout(() => void run(v, true), 220); return () => clearTimeout(t); }, [v, touched, m.live, run]);
  useEffect(() => () => job.current?.cancel(), []);
  const set = (id: string, x: FieldValue) => { setTouched(true); setV((o) => ({ ...o, [id]: x })); };
  const example = async () => { const { exampleValues } = await import("@blackforge/toolkit"); const x = { ...defaults(m.fields), ...exampleValues(m) }; setV(x); setTouched(m.live); if (!m.live) void run(x); };
  const clear = () => { job.current?.cancel(); seq.current++; setV(defaults(m.fields)); setR(null); setErr(null); setTouched(false); setBusy(false); };
  const text = r ? r.blocks.map((b) => `${"label" in b ? `${b.label}\n` : ""}${asText(b)}`).join("\n\n") : "";
  return (
    <Page title={m.name} sub={m.summary} back={{ href: `/toolkit?category=${m.category}`, label: categories.find((c) => c.id === m.category)!.label }} actions={<Button icon={Star} aria-pressed={starred} onClick={() => (starred ? unstar : star).mutate(undefined)} className={starred ? "[&_svg]:fill-current text-cyan" : ""}>{starred ? "Starred" : "Star"}</Button>}>
      <div className="grid gap-x-10 gap-y-4 lg:grid-cols-[minmax(320px,5fr)_7fr]">
        <form className="min-w-0" onSubmit={(e) => { e.preventDefault(); void run(v); }}>
          <Region title="Input" actions={<><Button small kind="quiet" onClick={() => void example()}>Use example</Button><Button small kind="quiet" icon={Eraser} onClick={clear}>Clear</Button></>}>
            <div className="space-y-4">{m.fields.filter((f) => !f.showWhen || f.showWhen.in.includes(v[f.showWhen.field] as string | boolean)).map((f) => <One key={f.id} f={f} v={v[f.id]} error={err?.field === f.id ? err.message : undefined} set={(x) => set(f.id, x)} />)}</div>
            <div className="mt-5 flex items-center gap-3"><Button type="submit" kind="primary" icon={Play} busy={busy && !m.live}>Run</Button>{busy && !m.live && <Button kind="quiet" onClick={() => { job.current?.cancel(); seq.current++; setBusy(false); }}>Stop</Button>}{m.live && <span className="text-cap text-ink-3">Updates as you type</span>}</div>
          </Region>
          <Region title="How to use it"><ol className="list-decimal space-y-1 pl-5 text-label text-ink-2">{m.instructions.map((s) => <li key={s}>{s}</li>)}</ol></Region>
          <Region title="Your data"><p className="text-label text-ink-2">{m.privacy}</p><p className="mt-1.5 text-label text-ink-2">BLACKFORGE records only that you used this tool, never what you entered.</p></Region>
          {m.limitations && <Region title="Limits"><ul className="list-disc space-y-1 pl-5 text-label text-ink-2">{m.limitations.map((s) => <li key={s}>{s}</li>)}</ul></Region>}
        </form>
        <section aria-label="Result" aria-busy={busy} aria-live="polite" className="min-w-0">
          {err && <Notice tone="crit" title="Check the input">{err.message}</Notice>}
          {r ? <><div className="flex justify-end gap-1 border-t border-line py-2"><CopyButton text={text} label="Copy all" /><Button small kind="quiet" icon={Download} onClick={() => saveAs(JSON.stringify({ tool: m.slug, created: new Date().toISOString(), result: r.blocks }, null, 2), `${m.slug}.json`, "application/json")}>Save JSON</Button></div><Blocks blocks={r.blocks} slug={slug} /></> : !err && <div className="border-t border-line py-12 text-ink-3">{busy ? "Working…" : "The result will appear here. Choose “Use example” to see what this tool does."}</div>}
        </section>
      </div>
    </Page>
  );
}
function One({ f, v, set, error }: { f: TF; v: FieldValue; set: (v: FieldValue) => void; error?: string }) {
  const [over, setOver] = useState(false);
  if (f.type === "toggle") return <Toggle label={f.label} help={f.help} checked={!!v} onChange={set} />;
  const files = v instanceof File ? [v] : Array.isArray(v) ? v : [];
  return <Field label={f.label} help={f.help} required={f.required || f.type === "select"} error={error}>{(p) => {
    if (f.type === "textarea") return <Textarea {...p} value={String(v ?? "")} rows={f.rows ?? 8} placeholder={f.placeholder} spellCheck={false} autoComplete="off" autoCapitalize="off" onChange={(e) => set(e.target.value)} className={f.mono === false ? "" : "font-mono text-[13px]"} />;
    if (f.type === "select") return <Select {...p} value={String(v)} options={f.options} onChange={(e) => set(e.target.value)} />;
    if (f.type === "number") return <Input {...p} type="number" min={f.min} max={f.max} step={f.step} value={v === null ? "" : String(v)} onChange={(e) => set(e.target.value === "" ? null : Number(e.target.value))} />;
    if (f.type === "file") return <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const l = [...e.dataTransfer.files]; if (l.length) set(f.multiple ? l : l[0]); }} className={cx("relative flex min-h-20 items-center gap-3 rounded-md border border-dashed px-4 py-3 focus-within:outline-2 focus-within:outline-cyan", over ? "border-cyan bg-hover" : "border-line-strong")}><Upload size={18} aria-hidden className="shrink-0 text-ink-3" /><div className="min-w-0 text-label">{files.length ? files.map((x, i) => <p key={i} className="truncate">{x.name} <span className="text-ink-3">{bytes(x.size)}</span></p>) : <><p>Choose {f.multiple ? "files" : "a file"} or drop {f.multiple ? "them" : "it"} here</p><p className="text-cap text-ink-3">Up to {bytes(f.maxBytes)}. Read on this device only.</p></>}</div><input {...p} required={undefined} type="file" accept={f.accept} multiple={f.multiple} onChange={(e) => { const l = [...(e.target.files ?? [])]; if (l.length) set(f.multiple ? l : l[0]); e.target.value = ""; }} className="absolute inset-0 cursor-pointer opacity-0" /></div>;
    return <Input {...p} type={f.type === "secret" ? "password" : "text"} value={String(v ?? "")} placeholder={"placeholder" in f ? f.placeholder : undefined} autoComplete={f.type === "secret" ? "new-password" : "off"} autoCapitalize="off" spellCheck={false} data-1p-ignore={f.type === "secret" || undefined} onChange={(e) => set(e.target.value)} className={f.type === "text" && f.mono ? "font-mono" : ""} />;
  }}</Field>;
}
