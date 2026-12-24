"use client";
import { Bold, Heading2, List, ListOrdered } from "lucide-react";
import { useRef, useState } from "react";
import { Md } from "./ui";
/** Plain text with light formatting. What you see in the preview is what gets published. */
export function Editor({ name, label, initial }: { name: string; label: string; initial: string }) {
  const [v, set] = useState(initial), [view, setView] = useState(false), ref = useRef<HTMLTextAreaElement>(null);
  const wrap = (a: string, b = "", line = false) => { const t = ref.current!; const s = line ? v.lastIndexOf("\n", t.selectionStart - 1) + 1 : t.selectionStart, e = t.selectionEnd, mid = v.slice(s, e), next = line ? mid.split("\n").map((x, i) => (a === "1. " ? `${i + 1}. ` : a) + x).join("\n") : a + (mid || "text") + b; set(v.slice(0, s) + next + v.slice(e)); requestAnimationFrame(() => { t.focus(); t.setSelectionRange(s, s + next.length); }); };
  return <div><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><label htmlFor={`f-${name}`} className="font-display text-[0.94rem] font-medium">{label}</label><div className="flex gap-1">{!view && ([["Heading", Heading2, () => wrap("## ", "", true)], ["Bold", Bold, () => wrap("**", "**")], ["Bullet list", List, () => wrap("- ", "", true)], ["Numbered list", ListOrdered, () => wrap("1. ", "", true)]] as const).map(([l, I, fn]) => <button key={l} type="button" className="btn btn-quiet !min-h-9 !px-2.5" aria-label={l} title={l} onClick={fn}><I size={17} aria-hidden /></button>)}<button type="button" className="btn btn-secondary !min-h-9" aria-pressed={view} onClick={() => setView(!view)}>{view ? "Keep writing" : "Preview"}</button></div></div>
    <textarea ref={ref} id={`f-${name}`} name={name} value={v} onChange={(e) => set(e.target.value)} rows={26} className={`control font-mono !text-[0.86rem] leading-relaxed ${view ? "hidden" : ""}`} />{view && <div className="panel min-h-96 p-6"><Md src={v} /></div>}</div>;
}
