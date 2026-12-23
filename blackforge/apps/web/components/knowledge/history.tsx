"use client";
import { useMemo, useState } from "react";
import { useGet, useSend } from "@/lib/api";
import { cx, num, plural, time } from "@/lib/format";
import { useCan } from "@/lib/me";
import { Button, Dialog, Empty, Load, Notice, useToast } from "../ui";
import { REFRESH, type D } from "./common";
import { diffLines, hunks } from "./diff";
import { Reader } from "./reader";

export function History({ a, versions, titles, onRestored }: { a: D; versions: D[]; titles: Record<string, string>; onRestored: () => void }) {
  const can = useCan(), toast = useToast(), [at, setAt] = useState<number | undefined>(versions[0]?.version), [show, setShow] = useState<"diff" | "text">("diff"), [ask, setAsk] = useState(false);
  const q = useGet<D>(at ? `/kb/articles/${a.id}/versions/${at}` : null, { staleTime: Infinity });
  const m = useSend<D, D>("PATCH", `/kb/articles/${a.id}`, { refresh: REFRESH, body: (v) => ({ title: v.title, body: v.body }), onSuccess: (r) => { toast(`Version ${at} restored as version ${r.version}`); setAsk(false); onRestored(); } });
  if (!versions.length) return <Empty title="No earlier versions">Every time the title or text of this note is saved, the text it replaces is kept here.</Empty>;
  return (
    <div className="grid gap-x-10 gap-y-4 lg:grid-cols-[240px_minmax(0,1fr)]">
      <ol aria-label="Earlier versions" className="max-lg:flex max-lg:overflow-x-auto max-lg:pb-2 lg:border-t lg:border-line">
        <li className="shrink-0 px-3 py-2.5 text-label lg:border-b lg:border-line"><p className="font-medium">Version {a.version}</p><p className="text-cap text-ink-3">Current text</p></li>
        {versions.map((v) => <li key={v.version} className="shrink-0 lg:border-b lg:border-line"><button type="button" aria-current={v.version === at ? "true" : undefined} onClick={() => setAt(v.version)} className={cx("w-full px-3 py-2.5 text-left text-label max-lg:rounded-md", v.version === at ? "bg-hover" : "hover:bg-hover/50")}><span className="font-medium">Version {v.version}</span><span className="block text-cap text-ink-3">Replaced {time(v.created_at)}{v.author && <><br />by {v.author}</>}</span></button></li>)}</ol>
      <div className="min-w-0"><Load q={q}>{(v) => <>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div role="group" aria-label="Show" className="flex rounded-md border border-line-strong p-0.5">{([["diff", "What has changed since"], ["text", "Full text"]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={show === id} onClick={() => setShow(id)} className={cx("h-7 rounded-sm px-2.5 text-label pointer-coarse:h-10", show === id ? "bg-hover font-medium" : "text-ink-3 hover:text-ink")}>{label}</button>)}</div>{can && <Button onClick={() => setAsk(true)}>Restore version {v.version}</Button>}</div>
        {v.title !== a.title && <p className="mb-3 text-label"><span className="text-ink-3">Title was </span><span className="font-medium">{v.title}</span></p>}
        {show === "diff" ? <Diff before={v.body} after={a.body} from={v.version} /> : <Reader source={v.body} titles={titles} />}</>}</Load></div>
      <Dialog open={ask} onClose={() => setAsk(false)} title={`Restore version ${at}?`} footer={<><Button onClick={() => setAsk(false)}>Cancel</Button><Button kind="primary" busy={m.isPending} onClick={() => q.data && m.mutate(q.data)}>Restore version {at}</Button></>}><p className="text-ink-2">Its title and text become the current version. What is there now is kept in this history, so you can go back.</p>{m.error && <Notice tone="crit">{m.error.message}</Notice>}</Dialog>
    </div>
  );
}
function Diff({ before, after, from }: { before: string; after: string; from: number }) {
  const { rows, added, removed } = useMemo(() => { const l = diffLines(before, after); return { rows: hunks(l), added: l.filter((x) => x.op === "add").length, removed: l.filter((x) => x.op === "del").length }; }, [before, after]);
  if (!added && !removed) return <p className="py-4 text-label text-ink-3">The text of version {from} is the same as the current text.</p>;
  return (
    <div><p className="mb-2 text-label text-ink-3">{plural(added, "line")} added and {plural(removed, "line")} removed since version {from}</p>
      <div className="overflow-x-auto rounded-md border border-line" tabIndex={0} role="region" aria-label="Changes"><table className="data w-full border-collapse"><tbody>{rows.map((r, i) => "skip" in r ? <tr key={i} className="bg-raised text-ink-3"><td colSpan={4} className="px-3 py-1">{num(r.skip)} unchanged {r.skip === 1 ? "line" : "lines"}</td></tr>
        : <tr key={i} className={r.op === "add" ? "bg-good/12" : r.op === "del" ? "bg-crit/12" : ""}><td className="w-10 select-none px-2 text-right align-top text-ink-2">{r.a ?? ""}</td><td className="w-10 select-none px-2 text-right align-top text-ink-2">{r.b ?? ""}</td><td className="w-5 select-none text-center align-top font-semibold"><span aria-hidden>{r.op === "add" ? "+" : r.op === "del" ? "−" : ""}</span><span className="sr-only">{r.op === "add" ? "Added" : r.op === "del" ? "Removed" : ""}</span></td><td className="whitespace-pre-wrap py-px pr-3 [overflow-wrap:anywhere]">{r.text || " "}</td></tr>)}</tbody></table></div></div>
  );
}
