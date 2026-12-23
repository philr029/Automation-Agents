"use client";
import { ChevronRight } from "lucide-react";
import { useEffect, useMemo } from "react";
import { Empty, Facts, LinkButton, Load, Status } from "@/components/ui";
import { useGet } from "@/lib/api";
import { plural, words } from "@/lib/format";
import { Filters, SearchBox, Techniques, useUrl, type Alert, type List, type Rule } from "./shared";

const Items = ({ title, items }: { title: string; items: string[] }) => <div className="min-w-0"><h2 className="mb-1.5 text-head">{title}</h2><ul className="list-disc space-y-1 pl-5 text-label text-ink-2 marker:text-ink-3">{items.map((t) => <li key={t}>{t}</li>)}</ul></div>;
const shown = (v: unknown) => (Array.isArray(v) ? (v.length ? v.join(", ") : "None") : typeof v === "boolean" ? (v ? "Yes" : "No") : String(v));
export function Rules() {
  const url = useUrl(), q = useGet<{ items: Rule[] }>("/rules", { staleTime: 3_600_000 }), alerts = useGet<List<Alert>>("/alerts?limit=500"), find = url.get("q").toLowerCase(), target = url.get("rule");
  const counts = useMemo(() => { const m: Record<string, number> = {}; for (const a of alerts.data?.items ?? []) m[a.rule_id] = (m[a.rule_id] ?? 0) + 1; return m; }, [alerts.data]);
  useEffect(() => { if (target && q.data) document.getElementById(`rule-${target}`)?.scrollIntoView({ block: "center" }); }, [target, q.data]);
  return (
    <>
      <Filters><SearchBox label="Search rules" value={url.get("q")} onChange={(v) => url.set({ q: v })} /></Filters>
      <p className="mb-3 max-w-[80ch] text-label text-ink-3">Rules run once over each log import. They describe behaviour, not intent, so a match is a reason to look. Thresholds are part of the product and can’t be changed here.</p>
      <Load q={q} rows={8}>{(d) => { const list = d.items.filter((r) => !find || [r.id, r.title, r.description, ...r.mitre, ...r.false_positives].some((t) => t.toLowerCase().includes(find))); return list.length ? <div className="border-t border-line">{list.map((r) => (
        <details key={r.id} id={`rule-${r.id}`} open={target === r.id || undefined} className="group scroll-mt-20 border-b border-line">
          <summary className="flex min-h-13 list-none items-center gap-3 py-2.5 hover:bg-hover/50 [&::-webkit-details-marker]:hidden"><ChevronRight size={16} aria-hidden className="shrink-0 text-ink-3 transition-transform group-open:rotate-90" /><span className="min-w-0 flex-1"><span className="font-medium">{r.title}</span><span className="block text-label text-ink-3">{r.description}</span></span><span className="flex shrink-0 flex-col items-end gap-0.5 sm:flex-row sm:items-center sm:gap-6">{!!counts[r.id] && <span className="text-label text-ink-2">{plural(counts[r.id], "alert")}</span>}<span className="sm:w-28"><Status value={r.severity === "informational" ? "info" : r.severity} /></span></span></summary>
          <div className="space-y-5 pb-6 pl-7 pt-1"><p className="max-w-[72ch] text-ink-2">{r.rationale}</p><div className="grid gap-x-10 gap-y-5 md:grid-cols-2"><Items title="Ordinary activity that can match" items={r.false_positives} /><Items title="What to check" items={r.recommended_steps} /></div>
            <div className="grid gap-x-10 md:grid-cols-2"><Facts className="grid-cols-1 content-start" rows={[["Rule", <span key="i" className="data">{r.id}</span>], ["ATT&CK", <Techniques key="t" ids={r.mitre} />]]} />{Object.keys(r.parameters).length > 0 && <Facts className="grid-cols-1 content-start" rows={Object.entries(r.parameters).map(([k, v]) => [words(k), shown(v)])} />}</div>
            {!!counts[r.id] && <LinkButton small href={`/soc?status=all&rule=${encodeURIComponent(r.id)}`}>Show {plural(counts[r.id], "alert")}</LinkButton>}</div>
        </details>))}</div> : <Empty title="No rules match that search" />; }}</Load>
    </>
  );
}
