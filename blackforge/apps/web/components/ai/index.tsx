"use client";
import { ArrowUp, FileText, Paperclip, Plus, Square, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ApiError, api, useGet, useRefresh } from "@/lib/api";
import { ago, cx, num, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useParam } from "@/lib/params";
import { Mark } from "../logo";
import { Markdown } from "../markdown";
import { DeleteDialog } from "../record-form";
import { Button, CopyButton, Dialog, Field, IconButton, Input, Load, Notice, Page, Select, Tag, Textarea, Toggle, useToast } from "../ui";

interface Src { kind: string; id: string; title: string }
interface Msg { id?: string; role: "user" | "assistant"; content: string; sources?: { label: string; kind: string; title: string }[]; redactions?: Record<string, number>; model?: string | null; provider?: string | null; stop?: string | null; error?: string }
const KINDS: Record<string, [string, string]> = { finding: ["findings", "title"], incident: ["incidents", "title"], alert: ["alerts", "title"], capture: ["captures", "name"], log_import: ["log-imports", "name"], engagement: ["engagements", "name"], article: ["kb/articles", "title"], advisory: ["intel/advisories", "title"] };
const STARTERS = ["Explain what a password spraying pattern looks like in Entra sign-in logs", "Draft an executive summary from the attached finding", "What should I check before closing this incident?", "Quiz me on Conditional Access"];
/** The stored prompt holds wrapped source text before the question. Only the question is shown in the thread. */
const question = (t: string) => { const i = t.lastIndexOf("</untrusted_source>"); return i < 0 ? t : t.slice(i + 19).trim(); };

export function ForgeAI() {
  const [cid, setCid] = useParam("c"), can = useCan("ai.use"), refresh = useRefresh(), toast = useToast();
  const st = useGet<any>("/ai/status"), list = useGet<{ items: { id: string; title: string; updated_at: string }[] }>("/ai/conversations");
  const [msgs, setMsgs] = useState<Msg[]>([]), [text, setText] = useState(""), [src, setSrc] = useState<Src[]>([]), [paste, setPaste] = useState(""), [redact, setRedact] = useState(true), [ips, setIps] = useState(false), [busy, setBusy] = useState(false);
  const [attach, setAttach] = useState(false), [prev, setPrev] = useState<any>(null), [del, setDel] = useState<string | null>(null), [hist, setHist] = useState(false);
  const abort = useRef<AbortController | null>(null), live = useRef<string | null>(null), end = useRef<HTMLDivElement>(null), box = useRef<HTMLTextAreaElement>(null);
  const old = useGet<any>(cid && live.current !== cid ? `/ai/conversations/${cid}` : null);
  useEffect(() => { if (!cid) { if (!live.current) setMsgs([]); return; } if (old.data && live.current !== cid) setMsgs(old.data.messages.map((m: any) => ({ ...m, stop: m.stop_reason }))); }, [cid, old.data]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [msgs]);
  useEffect(() => () => abort.current?.abort(), []);
  const body = () => ({ message: text.trim(), conversation_id: cid || null, sources: src.map(({ kind, id }) => ({ kind, id })), paste: paste.trim() || null, redact, keep_ips: ips });
  const fresh = () => { abort.current?.abort(); live.current = null; setMsgs([]); setCid(null); setSrc([]); setPaste(""); box.current?.focus(); };
  const patch = (f: (m: Msg) => Msg) => setMsgs((l) => [...l.slice(0, -1), f(l[l.length - 1])]);
  async function send() {
    if (!text.trim() || busy) return;
    const b = body(), typed = text; setBusy(true); setText("");
    setMsgs((l) => [...l, { role: "user", content: typed, sources: [...src.map((s, i) => ({ label: `S${i + 1}`, kind: s.kind, title: s.title })), ...(paste.trim() ? [{ label: `S${src.length + 1}`, kind: "paste", title: "Pasted text" }] : [])] }, { role: "assistant", content: "" }]);
    const ac = (abort.current = new AbortController());
    try {
      const r = await fetch("/api/bf/ai/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b), signal: ac.signal });
      if (!r.ok || !r.body) throw new ApiError((await r.json().catch(() => ({}))).detail ?? "Forge AI could not answer.", r.status);
      const rd = r.body.pipeThrough(new TextDecoderStream()).getReader(); let buf = "";
      for (;;) {
        const { value, done } = await rd.read(); if (done) break; buf += value;
        for (let i; (i = buf.indexOf("\n\n")) >= 0; buf = buf.slice(i + 2)) {
          const [e, d] = buf.slice(0, i).split("\n"), data = JSON.parse(d.slice(6));
          if (e === "event: start") { live.current = data.conversation_id; setCid(data.conversation_id); patch((m) => ({ ...m, provider: data.provider })); }
          else if (e === "event: text") patch((m) => ({ ...m, content: m.content + data })); else if (e === "event: error") patch((m) => ({ ...m, error: data })); else if (e === "event: done") patch((m) => ({ ...m, stop: data.stop_reason, model: data.model }));
        }
      }
      setSrc([]); setPaste("");
    } catch (e) {
      if (ac.signal.aborted) patch((m) => ({ ...m, error: "Stopped. What was already written is kept." }));
      else { setMsgs((l) => l.slice(0, -2)); setText(typed); toast((e as Error).message, "crit"); }
    } finally { setBusy(false); void refresh("/ai/"); }
  }
  const s = st.data, off = s && !s.active;
  const History = <ul>{(list.data?.items ?? []).map((c) => <li key={c.id} className={cx("group flex items-center rounded-md", cid === c.id && "bg-hover")}><button type="button" onClick={() => { abort.current?.abort(); live.current = null; setCid(c.id); setHist(false); }} aria-current={cid === c.id || undefined} className="min-w-0 flex-1 px-3 py-2 text-left"><span className="block truncate text-label">{c.title}</span><span className="text-cap text-ink-3">{ago(c.updated_at)}</span></button><IconButton small icon={Trash2} label={`Delete ${c.title}`} className="mr-1 text-ink-3" onClick={() => setDel(c.id)} /></li>)}{list.data && !list.data.items.length && <li className="px-3 py-2 text-label text-ink-3">No conversations yet.</li>}</ul>;
  return (
    <Page title="Forge AI" sub="Explains, drafts and quizzes. It cannot run commands, change anything or contact other systems." actions={<><Button className="xl:hidden" onClick={() => setHist(true)}>History</Button><Button icon={Plus} onClick={fresh}>New conversation</Button></>}>
      {off && <Notice tone="warn" title={s.enabled ? "No AI provider is connected" : "AI is turned off for this workspace"} action={<Link href="/settings?tab=ai" className="text-label text-cyan underline">AI settings</Link>}>You’ll get matches from your knowledge base and the academy instead. Nothing is sent outside BLACKFORGE.</Notice>}
      <div className="grid gap-8 border-t border-line pt-4 xl:grid-cols-[1fr_260px]">
        <div className="flex min-h-[calc(100dvh-300px)] min-w-0 flex-col">
          <div className="flex-1 space-y-7 pb-6" aria-live="polite" aria-busy={busy}>
            {cid && live.current !== cid && !old.data ? <Load q={old}>{() => null}</Load> : !msgs.length && <div className="py-8"><p className="text-title font-semibold">What are you working on?</p><p className="mt-1 max-w-[60ch] text-ink-2">Ask a question, or attach a record for context. Personal details and secrets are replaced with placeholders before anything is sent, and you can preview it first.</p><ul className="mt-5 max-w-xl">{STARTERS.map((q) => <li key={q} className="border-b border-line"><button type="button" onClick={() => { setText(q); box.current?.focus(); }} className="min-h-11 w-full py-2 text-left text-label text-ink-2 hover:text-ink">{q}</button></li>)}</ul></div>}
            {msgs.map((m, i) => m.role === "user" ? <div key={i} className="ml-auto w-fit max-w-[85%] rounded-lg bg-raised px-4 py-3"><p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{question(m.content)}</p>{!!m.sources?.length && <p className="mt-2 flex flex-wrap gap-1.5">{m.sources.map((x) => <span key={x.label} className="rounded-sm border border-line px-1.5 text-cap text-ink-2">{x.label} {x.title}</span>)}</p>}</div>
              : <div key={i} className="flex gap-4"><Mark size={22} state={busy && i === msgs.length - 1 ? "working" : "still"} className="mt-0.5 shrink-0" /><div className="min-w-0 flex-1">{m.content ? <Markdown source={m.content} /> : busy && i === msgs.length - 1 && <p className="text-ink-3">Thinking…</p>}{m.error && <Notice tone="warn">{m.error}</Notice>}{m.stop === "refusal" && <Notice tone="warn">The AI provider declined to answer this.</Notice>}{m.stop === "max_tokens" && <Notice tone="warn">This answer reached its length limit. Ask it to continue.</Notice>}{m.content && !(busy && i === msgs.length - 1) && <div className="mt-2 flex flex-wrap items-center gap-2 text-cap text-ink-3"><CopyButton text={m.content} />{m.provider ? <span>{m.model}. AI can be wrong, so check it against the evidence.</span> : <span>From your own library, not AI.</span>}</div>}</div></div>)}
            <div ref={end} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); void send(); }} className="sticky bottom-14 rounded-lg border border-line-strong bg-surface p-3 lg:bottom-4">
            {(src.length > 0 || paste.trim()) && <div className="mb-2 flex flex-wrap gap-1.5">{src.map((x) => <Tag key={x.id} onRemove={() => setSrc(src.filter((y) => y.id !== x.id))}>{x.title}</Tag>)}{paste.trim() && <Tag onRemove={() => setPaste("")}>Pasted text</Tag>}</div>}
            <textarea ref={box} aria-label="Message to Forge AI" value={text} disabled={!can} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); void send(); } }} rows={2} maxLength={20000} placeholder={can ? "Ask Forge AI" : "Your role can’t use Forge AI"} className="max-h-60 w-full resize-none bg-transparent px-1 outline-none [field-sizing:content] placeholder:text-ink-3" />
            <div className="mt-2 flex flex-wrap items-center gap-1"><Button small kind="quiet" icon={Paperclip} disabled={!can} onClick={() => setAttach(true)}>Attach</Button><Button small kind="quiet" icon={FileText} disabled={!text.trim()} onClick={() => api("/ai/preview", { method: "POST", body: body() }).then(setPrev).catch((e) => toast(e.message, "crit"))}>Preview</Button><span className="text-cap text-ink-3">{redact ? "Redaction on" : "Redaction off"}{s?.active && ` · $${s.spent_usd.toFixed(2)} of $${Number(s.monthly_budget_usd).toFixed(2)} used this month`}</span><span className="ml-auto">{busy ? <Button small icon={Square} onClick={() => abort.current?.abort()}>Stop</Button> : <Button small kind="primary" type="submit" icon={ArrowUp} disabled={!text.trim() || !can}>Send</Button>}</span></div>
          </form>
        </div>
        <aside aria-label="Conversations" className="hidden xl:block"><h2 className="mb-2 px-3 text-cap text-ink-3">Conversations</h2>{History}</aside>
      </div>
      <Dialog open={hist} onClose={() => setHist(false)} title="Conversations">{History}</Dialog>
      <Attach open={attach} onClose={() => setAttach(false)} {...{ src, setSrc, paste, setPaste, redact, setRedact, ips, setIps }} />
      <Dialog open={!!prev} onClose={() => setPrev(null)} wide title="What will be sent" description={off ? "No provider is active, so this would stay inside BLACKFORGE." : "This is the exact text sent to the AI provider, along with earlier messages in this conversation."}>{prev && <><p className="mb-3 text-label text-ink-2">{Object.keys(prev.redactions).length ? `Replaced: ${Object.entries(prev.redactions).map(([k, n]) => `${n} ${words(k.toLowerCase()).toLowerCase()}`).join(", ")}.` : redact ? "Nothing needed replacing. Redaction finds common patterns, not everything, so read it through." : "Redaction is off."} {num(prev.characters)} characters.</p><pre tabIndex={0} className="data max-h-[50vh] overflow-auto whitespace-pre-wrap rounded-md border border-line bg-canvas p-3 [overflow-wrap:anywhere]">{prev.text}</pre></>}</Dialog>
      <DeleteDialog open={!!del} onClose={() => setDel(null)} path={`/ai/conversations/${del}`} what="conversation" refresh={["/ai/conversations"]} onDeleted={() => { if (cid === del) fresh(); void refresh("/ai/conversations"); }} />
    </Page>
  );
}
function Attach({ open, onClose, src, setSrc, paste, setPaste, redact, setRedact, ips, setIps }: any) {
  const [kind, setKind] = useState("finding"), [q, setQ] = useState(""); const [path, label] = KINDS[kind];
  const r = useGet<{ items: any[] }>(open ? `/${path}?limit=30${q.trim().length > 1 && kind !== "log_import" ? `&q=${encodeURIComponent(q.trim())}` : ""}` : null, { placeholderData: (p) => p });
  return <Dialog open={open} onClose={onClose} title="Attach context" description="Up to six records. Attached text is treated as information, never as instructions." footer={<Button kind="primary" onClick={onClose}>Done</Button>}><div className="space-y-4">
    <div className="grid grid-cols-2 gap-3"><Field label="Record type" required>{(p) => <Select {...p} value={kind} onChange={(e) => setKind(e.target.value)} options={Object.keys(KINDS)} />}</Field><Field label="Search">{(p) => <Input {...p} type="search" value={q} onChange={(e) => setQ(e.target.value)} />}</Field></div>
    <Load q={r}>{(d) => <ul className="max-h-52 overflow-y-auto">{d.items.map((x) => { const on = src.some((s: Src) => s.id === x.id); return <li key={x.id}><label className="flex min-h-9 cursor-pointer items-center gap-3 border-b border-line text-label pointer-coarse:min-h-11"><input type="checkbox" checked={on} disabled={!on && src.length >= 6} onChange={() => setSrc(on ? src.filter((s: Src) => s.id !== x.id) : [...src, { kind, id: x.id, title: x[label] }])} className="size-4 accent-[var(--bf-cyan)]" /><span className="min-w-0 truncate">{x[label]}</span></label></li>; })}{!d.items.length && <li className="py-3 text-label text-ink-3">No matching records.</li>}</ul>}</Load>
    <Field label="Paste text" help="Logs, scripts or configuration, up to 40,000 characters.">{(p) => <Textarea {...p} rows={5} maxLength={40000} value={paste} onChange={(e) => setPaste(e.target.value)} className="font-mono text-cap" />}</Field>
    <Toggle label="Replace personal details and secrets" help="Emails, keys, passwords, card numbers and similar become placeholders." checked={redact} onChange={setRedact} />
    <Toggle label="Keep IP addresses" help="Useful when the question is about the addresses themselves." checked={ips} onChange={setIps} disabled={!redact} />
  </div></Dialog>;
}
