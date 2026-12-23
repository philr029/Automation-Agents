"use client";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, useRefresh, type ApiError } from "@/lib/api";
import { cx, num, plural } from "@/lib/format";
import { useMe } from "@/lib/me";
import { Button, Dialog, Input, Notice, Skeleton, useToast } from "../ui";
import { REFRESH, useIndex, type D } from "./common";
import { lossless } from "./markdown-doc";
import { Reader } from "./reader";
import type { Insert } from "./rich";

const Rich = dynamic(() => import("./rich"), { ssr: false, loading: () => <Skeleton rows={6} /> });
const RICH_LIMIT = 60_000, MAX = 500_000;
interface Draft { title: string; body: string; version: number }
export const draftKey = (user: string, id: string) => `bf-note:${user}:${id}`;
export const readDraft = (key: string): Draft | null => { try { const d = JSON.parse(sessionStorage.getItem(key) ?? "null"); return typeof d?.title === "string" && typeof d.body === "string" && typeof d.version === "number" ? d : null; } catch { return null; } };
const differs = (d: { title: string; body: string }, a: D) => d.title !== a.title || d.body !== a.body;

export function Edit({ a, titles, onDone }: { a: D; titles: Record<string, string>; onDone: () => void }) {
  const me = useMe(), router = useRouter(), refresh = useRefresh(), toast = useToast(), key = draftKey(me.id, a.id);
  const [base, setBase] = useState(a), [found] = useState(() => { const d = readDraft(key); return d && differs(d, a) ? d : null; }), [told, setTold] = useState(!!found), [title, setTitle] = useState(found?.title ?? a.title), [body, setBody] = useState<string>(found?.body ?? a.body), [from, setFrom] = useState(found?.version ?? a.version);
  const [state, setState] = useState<{ at: "idle" | "saving" | "saved" | "failed"; note?: string }>({ at: "idle" }), [clash, setClash] = useState<D | null>(null), [leave, setLeave] = useState<{ go: () => void } | null>(null), [linking, setLinking] = useState(false);
  const check = useMemo(() => (body.length > RICH_LIMIT ? { ok: false, problems: ["more text than the visual editor handles well"] } : lossless(body)), [body]);
  const [mode, setMode] = useState<"rich" | "source">(() => (check.ok ? "rich" : "source")), [round, setRound] = useState(0), dirty = differs({ title, body }, base), source = useRef<HTMLTextAreaElement>(null), rich = useRef<Insert>(null), now = useRef({ title, body, dirty, from }); now.current = { title, body, dirty, from };
  // Unsaved text is also kept in this tab, so a crash, a reload or the back button cannot lose it.
  useEffect(() => { try { if (dirty) sessionStorage.setItem(key, JSON.stringify({ title, body, version: from } satisfies Draft)); else sessionStorage.removeItem(key); } catch { /* storage is full or blocked */ } }, [key, title, body, dirty, from]);
  const save = useCallback(async (force = false): Promise<boolean> => {
    const { title: t, body: b, from: v } = now.current; if (!t.trim()) { setState({ at: "failed", note: "A note needs a title." }); return false; } if (b.length > MAX) { setState({ at: "failed", note: `This note is ${num(b.length - MAX)} characters over the limit of ${num(MAX)}.` }); return false; }
    setState({ at: "saving" });
    try {
      const current = await api<D>(`/kb/articles/${a.id}`); if (!force && current.version !== v && differs({ title: t, body: b }, current)) { setClash(current); setState({ at: "failed", note: "Someone else saved this note while you were editing." }); return false; }
      const r = differs({ title: t.trim(), body: b }, current) ? await api<D>(`/kb/articles/${a.id}`, { method: "PATCH", body: { title: t.trim(), body: b } }) : current;
      if (now.current.title === t) setTitle(r.title); setBase(r); setFrom(r.version); setClash(null); setTold(false); setState({ at: "saved", note: new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) }); void refresh(...REFRESH); return true;
    } catch (e) { setState({ at: "failed", note: (e as ApiError).message }); return false; }
  }, [a.id, refresh]);
  useEffect(() => { const k = (e: globalThis.KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") { e.preventDefault(); if (now.current.dirty) void save(); } }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [save]);
  const here = useRef(true);
  useEffect(() => {
    here.current = true; const unload = (e: BeforeUnloadEvent) => { if (now.current.dirty) e.preventDefault(); };
    const click = (e: globalThis.MouseEvent) => { const l = (e.target as HTMLElement).closest?.("a[href]") as HTMLAnchorElement | null; if (!now.current.dirty || !l || l.target === "_blank" || l.origin !== location.origin || e.button || e.ctrlKey || e.metaKey || e.shiftKey || l.getAttribute("href")!.startsWith("#")) return; e.preventDefault(); e.stopPropagation(); if (!l.closest(".ProseMirror, [data-preview]")) setLeave({ go: () => router.push(l.pathname + l.search + l.hash) }); };
    addEventListener("beforeunload", unload); document.addEventListener("click", click, true); return () => { removeEventListener("beforeunload", unload); document.removeEventListener("click", click, true); here.current = false; setTimeout(() => { if (!here.current && now.current.dirty) toast("Your unsaved changes are kept in this tab. Open the note to continue.", "warn"); }); };
  }, [router, toast]);
  const discard = () => { sessionStorage.removeItem(key); now.current.dirty = false; }, reset = () => { setTitle(base.title); setBody(base.body); setFrom(base.version); setTold(false); setRound((n) => n + 1); if (!lossless(base.body).ok) setMode("source"); };
  const finish = () => (dirty ? setLeave({ go: onDone }) : onDone());
  const link = (t: string) => { setLinking(false); if (mode === "rich") { rich.current?.wiki(t); return; } const el = source.current; if (!el) return; const s = el.selectionStart, next = `${body.slice(0, s)}[[${t}]]${body.slice(el.selectionEnd)}`; setBody(next); requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + t.length + 4, s + t.length + 4); }); };
  const status = state.at === "saving" ? "Saving" : state.at === "failed" ? "Not saved" : dirty ? "Unsaved changes" : state.at === "saved" ? `Saved at ${state.note}` : "No changes yet";
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Input aria-label="Title" value={title} maxLength={300} onChange={(e) => setTitle(e.target.value)} aria-invalid={!title.trim() || undefined} className="h-11 min-w-0 flex-1 basis-64 text-[18px] font-semibold" />
        <div className="flex items-center gap-2"><span role="status" className={cx("flex items-center gap-2 whitespace-nowrap text-label", state.at === "failed" ? "text-crit" : dirty ? "text-warn" : "text-ink-3")}><span aria-hidden className={cx("h-3.5 w-[3px] rounded-full", state.at === "failed" ? "bg-crit" : dirty ? "bg-warn" : state.at === "saved" ? "bg-good" : "bg-ink-3")} />{status}</span><Button onClick={finish}>Done</Button><Button kind="primary" busy={state.at === "saving"} disabled={!dirty} onClick={() => void save()}>Save</Button></div>
      </div>
      {state.at === "failed" && !clash && <Notice tone="crit" title="Your changes are not saved">{state.note} They are still here.</Notice>}
      {told && <Notice tone="warn" title="Continuing from unsaved changes" action={<Button small onClick={reset}>Discard them</Button>}>These changes were left in this browser tab and are not saved to the workspace yet.</Notice>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2">
        <div role="group" aria-label="Editor" className="flex rounded-md border border-line-strong p-0.5">{([["rich", "Visual"], ["source", "Markdown"]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={mode === id} disabled={id === "rich" && !check.ok} onClick={() => { if (id !== mode) { setMode(id); setRound((n) => n + 1); } }} className={cx("h-7 rounded-sm px-2.5 text-label disabled:opacity-45 pointer-coarse:h-10", mode === id ? "bg-hover font-medium" : "text-ink-3 hover:text-ink")}>{label}</button>)}</div>
        <div className="flex items-center gap-3 text-cap text-ink-3">{mode === "source" && <Button small kind="quiet" onClick={() => setLinking(true)}>Link to a note</Button>}<span className="tabular-nums">{plural(body.trim() ? body.trim().split(/\s+/).length : 0, "word")}</span></div>
      </div>
      {mode === "source" && !check.ok && <p className="pb-2 text-label text-ink-3">The visual editor is off because this note contains {check.problems.join(" and ")}. Opening it there would lose something, so edit the Markdown instead.</p>}
      {mode === "rich" ? <Rich key={round} initial={body} onChange={setBody} onLinkNote={() => setLinking(true)} handle={rich} />
        : <div className="grid gap-6 xl:grid-cols-2"><textarea ref={source} aria-label="Note text in Markdown" value={body} onChange={(e) => setBody(e.target.value)} spellCheck className="min-h-[62dvh] w-full resize-y rounded-md border border-line-strong bg-surface p-4 font-mono text-[13px] leading-[21px] focus-visible:outline-1 focus-visible:outline-offset-0" /><section aria-label="Preview" data-preview className="min-w-0 border-line max-xl:border-t max-xl:pt-4 xl:border-l xl:pl-6"><p className="mb-2 text-cap text-ink-3">Preview</p>{body.trim() ? <Reader source={body} titles={titles} /> : <p className="text-label text-ink-3">What you write appears here.</p>}</section></div>}
      <Dialog open={!!leave} onClose={() => setLeave(null)} title="Leave with unsaved changes?" footer={<><Button kind="danger" onClick={() => { const { go } = leave!; discard(); go(); }}>Discard changes</Button><Button onClick={() => setLeave(null)}>Keep editing</Button><Button kind="primary" busy={state.at === "saving"} onClick={() => { const { go } = leave!; void save().then((ok) => { if (ok) { now.current.dirty = false; go(); } else setLeave(null); }); }}>Save and leave</Button></>}><p className="text-ink-2">Your changes to “{title}” have not been saved.</p></Dialog>
      <Dialog open={!!clash} onClose={() => setClash(null)} title="This note has changed" footer={<><Button onClick={() => setClash(null)}>Keep editing</Button><Button onClick={() => { if (clash) { setBase(clash); setTitle(clash.title); setBody(clash.body); setFrom(clash.version); setClash(null); setTold(false); setState({ at: "idle" }); setRound((n) => n + 1); if (!lossless(clash.body).ok) setMode("source"); } }}>Use their version</Button><Button kind="primary" onClick={() => void save(true)}>Save mine on top</Button></>}><p className="text-ink-2">Version {clash?.version} was saved while you were editing version {from}. If you save yours, theirs stays in the history. If you use theirs, your unsaved text is gone.</p></Dialog>
      <NotePicker open={linking} not={a.id} onClose={() => setLinking(false)} onPick={link} />
    </div>
  );
}
function NotePicker({ open, not, onClose, onPick }: { open: boolean; not: string; onClose: () => void; onPick: (title: string) => void }) {
  const [q, setQ] = useState(""), { data } = useIndex(), t = q.trim(), list = (data?.items ?? []).filter((a) => a.id !== not && a.title.toLowerCase().includes(t.toLowerCase())).slice(0, 12); useEffect(() => { if (open) setQ(""); }, [open]);
  const can = t && !/[[\]\n]/.test(t) && !list.some((a) => a.title.toLowerCase() === t.toLowerCase());
  return <Dialog open={open} onClose={onClose} title="Link to a note" description="Links use the title, so rename with care."><form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (list[0]) onPick(list[0].title); else if (can) onPick(t); }}><Input aria-label="Find a note" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find by title" autoComplete="off" /></form><ul className="mt-2">{list.map((a) => <li key={a.id}><button type="button" onClick={() => onPick(a.title)} className="min-h-9 w-full rounded-md px-2.5 py-1.5 text-left text-label [overflow-wrap:anywhere] hover:bg-hover pointer-coarse:min-h-11">{a.title}</button></li>)}{can && <li><button type="button" onClick={() => onPick(t)} className="min-h-9 w-full rounded-md px-2.5 py-1.5 text-left text-label hover:bg-hover">Link to “{t}”, which doesn’t exist yet</button></li>}</ul></Dialog>;
}
