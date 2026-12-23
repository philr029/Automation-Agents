"use client";
import { categories, toolMeta } from "@blackforge/toolkit/meta";
import { Command as K } from "cmdk";
import { Anvil, CornerDownLeft, FilePlus2, Search, SunMoon, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { Dialog as D } from "radix-ui";
import { useDeferredValue, useEffect, useState } from "react";
import { useGet } from "@/lib/api";
import { CREATE, ITEMS } from "@/lib/nav";

const item = "flex min-h-10 cursor-pointer items-center gap-3 rounded-md px-3 text-label text-ink-2 data-[selected=true]:bg-hover data-[selected=true]:text-ink pointer-coarse:min-h-11";
const group = "px-2 pb-2 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-cap [&_[cmdk-group-heading]]:text-ink-3";
const has = (q: string, ...s: string[]) => { const t = s.join(" ").toLowerCase(); return q.toLowerCase().split(/\s+/).every((w) => t.includes(w)); };
export function Palette({ open, onClose, onTheme, onHelp }: { open: boolean; onClose: () => void; onTheme: () => void; onHelp: () => void }) {
  const router = useRouter(); const [q, setQ] = useState(""); const term = useDeferredValue(q.trim());
  const [slow, setSlow] = useState(""); useEffect(() => { const t = setTimeout(() => setSlow(term), 180); return () => clearTimeout(t); }, [term]);
  useEffect(() => { if (open) setQ(""); }, [open]);
  const found = useGet<{ items: { kind: string; id: string; title: string; sub?: string | null; href: string }[] }>(open && slow.length > 1 ? `/search?q=${encodeURIComponent(slow)}` : null, { placeholderData: (p) => p });
  const go = (href: string) => { onClose(); router.push(href); }; const act = (f: () => void) => { onClose(); f(); };
  const pages = ITEMS.filter((i) => has(term, i.label)), create = CREATE.filter((c) => has(term, c.label)), tools = term ? toolMeta.filter((t) => has(term, t.name, ...t.keywords)).slice(0, 7) : [], records = term.length > 1 ? (found.data?.items ?? []) : [];
  const Row = ({ v, icon: I, label, sub, run }: { v: string; icon: LucideIcon; label: string; sub?: string | null; run: () => void }) => <K.Item value={v} onSelect={run} className={item}><I size={16} aria-hidden className="shrink-0" /><span className="min-w-0 truncate">{label}</span>{sub && <span className="ml-auto max-w-[45%] shrink-0 truncate text-cap text-ink-3">{sub}</span>}</K.Item>;
  return (
    <D.Root open={open} onOpenChange={(o) => !o && onClose()}><D.Portal><D.Overlay className="bf-fade fixed inset-0 z-[70] bg-[var(--bf-scrim)]" /><D.Content aria-describedby={undefined} className="bf-in fixed inset-x-3 top-[8dvh] z-[70] mx-auto max-w-xl overflow-hidden rounded-lg border border-line-strong bg-surface"><D.Title className="sr-only">Search and commands</D.Title>
      <K shouldFilter={false} loop label="Search and commands"><div className="flex items-center gap-3 border-b border-line px-4"><Search size={17} aria-hidden className="text-ink-3" /><K.Input value={q} onValueChange={setQ} placeholder="Search records, pages and tools" className="h-13 w-full bg-transparent py-3.5 text-[15px] outline-none placeholder:text-ink-3" /></div>
        <K.List className="max-h-[60dvh] overflow-y-auto pt-2">
          <K.Empty className="px-5 py-8 text-ink-2">{found.isFetching ? "Searching…" : `Nothing matches “${term}”.`}</K.Empty>
          {pages.length > 0 && <K.Group heading="Go to" className={group}>{pages.map((p) => <Row key={p.href} v={`p-${p.href}`} icon={p.icon} label={p.label} sub={p.keys} run={() => go(p.href)} />)}</K.Group>}
          {tools.length > 0 && <K.Group heading="Tools" className={group}>{tools.map((t) => <Row key={t.slug} v={`t-${t.slug}`} icon={Anvil} label={t.name} sub={categories.find((c) => c.id === t.category)?.label} run={() => go(`/toolkit/${t.slug}`)} />)}</K.Group>}
          {create.length > 0 && <K.Group heading="Create" className={group}>{create.map((c) => <Row key={c.href} v={`c-${c.href}`} icon={FilePlus2} label={c.label} run={() => go(c.href)} />)}</K.Group>}
          {has(term, "switch theme light dark keyboard shortcuts") && <K.Group heading="Preferences" className={group}><Row v="theme" icon={SunMoon} label="Switch theme" run={() => act(onTheme)} /><Row v="keys" icon={CornerDownLeft} label="Keyboard shortcuts" sub="?" run={() => act(onHelp)} /></K.Group>}
          {/* Last, because records arrive after the rest and must not move what is already on screen. */}
          {records.length > 0 && <K.Group heading="Records" className={group}>{records.map((r) => <Row key={r.kind + r.id} v={`r-${r.kind}-${r.id}`} icon={CornerDownLeft} label={r.title} sub={r.kind} run={() => go(r.href)} />)}</K.Group>}
        </K.List></K></D.Content></D.Portal></D.Root>
  );
}
