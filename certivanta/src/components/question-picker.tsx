"use client";
import { X } from "lucide-react";
import { useState } from "react";
export type PickQuestion = { id: string; text: string; framework: string };
export function QuestionPicker({ name, label, questions, initial }: { name: string; label: string; questions: PickQuestion[]; initial: string[] }) {
  const [on, set] = useState(initial), [q, setQ] = useState(""), [fw, setFw] = useState("");
  const found = q || fw ? questions.filter((x) => !on.includes(x.id) && (!fw || x.framework === fw) && (x.id + x.text).toLowerCase().includes(q.toLowerCase())).slice(0, 12) : [];
  return <fieldset className="grid gap-3"><legend className="font-display text-[0.94rem] font-medium">{label}</legend>
    {on.map((x) => <input key={x} type="hidden" name={name} value={x} />)}
    {on.length > 0 && <ul className="grid gap-1.5">{on.map((x) => { const i = questions.find((y) => y.id === x); return <li key={x} className="flex items-center justify-between gap-3 rounded-control bg-sunken py-1 pl-3 pr-1 text-[0.9rem]"><span><span className="data">{x}</span> {i?.text}</span><button type="button" className="btn btn-quiet !min-h-9 !px-2" onClick={() => set(on.filter((y) => y !== x))} aria-label={`Remove ${x}`}><X size={16} aria-hidden /></button></li>; })}</ul>}
    <div className="grid gap-3 sm:grid-cols-[1fr_12rem]"><label className="grid gap-1 text-[0.84rem] text-muted">Find a requirement<input className="control" value={q} onChange={(e) => setQ(e.target.value)} type="search" onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} /></label><label className="grid gap-1 text-[0.84rem] text-muted">Framework<select className="control" value={fw} onChange={(e) => setFw(e.target.value)}><option value="">All yours</option>{[...new Set(questions.map((x) => x.framework))].map((f) => <option key={f}>{f}</option>)}</select></label></div>
    {found.length > 0 && <ul className="max-h-72 divide-y overflow-y-auto rounded-control border">{found.map((x) => <li key={x.id}><button type="button" className="w-full px-3 py-2 text-left text-[0.9rem] hover:bg-sunken" onClick={() => set([...on, x.id])}><span className="data">{x.id}</span> {x.text}<span className="small block">{x.framework}</span></button></li>)}</ul>}
    {(q || fw) && !found.length && <p className="small">Nothing left to add for that search.</p>}</fieldset>;
}
