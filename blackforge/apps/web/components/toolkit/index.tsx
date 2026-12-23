"use client";
import { categories, toolMeta } from "@blackforge/toolkit/meta";
import type { ToolMeta } from "@blackforge/toolkit/types";
import { Star } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import { useGet, useSend } from "@/lib/api";
import { cx, plural } from "@/lib/format";
import { useParam } from "@/lib/params";
import { Button, Empty, Input, Page, Region } from "../ui";

export function Toolkit() {
  const [cat, setCat] = useParam("category"), [q, setQ] = useState(""), term = useDeferredValue(q.trim().toLowerCase()), mine = useGet<{ favourites: string[]; recent: string[] }>("/tools");
  const star = useSend<void, string>("PUT", (s) => `/tools/favourites/${s}`, { refresh: ["/tools"], body: () => ({}) }), unstar = useSend<void, string>("DELETE", (s) => `/tools/favourites/${s}`, { refresh: ["/tools"] }), forget = useSend("DELETE", "/tools/history", { refresh: ["/tools"] });
  const fav = mine.data?.favourites ?? [], recent = (mine.data?.recent ?? []).filter((s) => !fav.includes(s));
  const hit = toolMeta.filter((t) => (!cat || t.category === cat) && term.split(/\s+/).every((w) => `${t.name} ${t.summary} ${t.keywords.join(" ")}`.toLowerCase().includes(w)));
  const List = ({ tools }: { tools: ToolMeta[] }) => <ul className="grid gap-x-10 sm:grid-cols-2 xl:grid-cols-3">{tools.map((t) => { const on = fav.includes(t.slug); return <li key={t.slug} className="relative flex items-start gap-2 border-b border-line py-3 hover:bg-hover/50"><div className="min-w-0 flex-1"><Link href={`/toolkit/${t.slug}`} prefetch={false} className="text-label font-medium after:absolute after:inset-0">{t.name}</Link><p className="text-cap text-ink-3">{t.summary}</p></div><button type="button" aria-label={`${on ? "Unstar" : "Star"} ${t.name}`} aria-pressed={on} onClick={() => (on ? unstar : star).mutate(t.slug)} className="relative z-10 grid size-8 shrink-0 place-items-center rounded-md text-ink-3 hover:text-ink pointer-coarse:size-11"><Star size={15} className={on ? "fill-current text-cyan" : ""} /></button></li>; })}</ul>;
  const pick = (s: string[]) => s.flatMap((x) => toolMeta.find((t) => t.slug === x) ?? []);
  const plain = !term && !cat;
  return (
    <Page title="Toolkit" sub={`${plural(toolMeta.length, "tool")} that run on this device. What you enter is not uploaded.`}>
      <div className="mb-6 space-y-3"><Input type="search" aria-label="Find a tool" placeholder="Find a tool, such as JWT, subnet or hash" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-md" /><div role="group" aria-label="Category" className="flex gap-1.5 overflow-x-auto pb-1">{[{ id: "", label: "All" }, ...categories].map((c) => <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => setCat(c.id || null)} className={cx("h-8 shrink-0 rounded-md px-3 text-label pointer-coarse:h-11", cat === c.id ? "bg-hover font-medium text-ink" : "text-ink-2 hover:bg-hover/60")}>{c.label}</button>)}</div></div>
      {plain && fav.length > 0 && <Region title="Starred"><List tools={pick(fav)} /></Region>}
      {plain && recent.length > 0 && <Region title="Recent" actions={<Button small kind="quiet" onClick={() => forget.mutate(undefined)}>Clear history</Button>}><List tools={pick(recent).slice(0, 6)} /></Region>}
      {categories.map((c) => { const l = hit.filter((t) => t.category === c.id); return l.length > 0 && <Region key={c.id} title={c.label} note={c.description}><List tools={l} /></Region>; })}
      {!hit.length && <Empty title={`No tool matches “${q}”`} action={<Button onClick={() => { setQ(""); setCat(null); }}>Show all tools</Button>} />}
    </Page>
  );
}
