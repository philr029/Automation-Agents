"use client";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useGet } from "@/lib/api";
import { num, plural, words } from "@/lib/format";
import { Bar, Facts, LinkButton, Load, Notice, Page, Region, Status } from "../ui";
import { Inline, Retired, retirement, usePaths, type D } from "./common";
import { SOURCES } from "./sources";

export function PathView({ slug }: { slug: string }) {
  const q = useGet<D>(`/learn/paths/${encodeURIComponent(slug)}`), all = usePaths();
  const p = q.data, next = p?.lessons.find((l: D) => l.status === "started") ?? p?.lessons.find((l: D) => l.status !== "complete"), done = p?.lessons.filter((l: D) => l.status === "complete").length ?? 0;
  return (
    <Page title={p?.title ?? "Learning path"} sub={p?.summary} back={{ href: "/academy", label: "Academy" }} actions={p && (next ? <LinkButton kind="primary" href={`/academy/${slug}/${next.slug}`}>{next.status === "started" ? "Continue" : done ? "Next lesson" : "Start first lesson"}</LinkButton> : <LinkButton href="/academy?tab=review">Review the cards</LinkButton>)}>
      <Load q={q} rows={8}>{(p) => { const find = (s: string) => all.data?.items.find((x) => x.slug === s), before = p.prerequisites.map(find).filter(Boolean) as D[], after = all.data?.items.filter((x) => x.prerequisites.includes(slug)) ?? [], sources = SOURCES[slug] ?? [], gone = retirement(p.disclaimer); return (
        <div className="grid gap-x-10 gap-y-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0">
            {p.disclaimer && <Notice tone={gone ? "warn" : "cyan"} title={gone ? "This exam has been retired" : "Independent study material"}>{gone && <p className="mb-1 font-medium text-ink">{gone}</p>}<p>{gone ? p.disclaimer.replace(gone, "").replace(/\s{2,}/g, " ") : p.disclaimer}</p></Notice>}
            <Region title={plural(p.lessons.length, "lesson")} flush>
              <ol>{p.lessons.map((l: D, i: number) => (
                <li key={l.slug} className="relative grid grid-cols-[28px_minmax(0,1fr)] gap-x-3 border-b border-line py-5 first:border-t hover:bg-hover/40">
                  <span aria-hidden className="pt-px text-[17px] font-medium leading-6 text-ink-3 tabular-nums">{i + 1}</span>
                  <div className="min-w-0"><div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1"><h3 className="text-[17px] leading-6"><Link href={`/academy/${slug}/${l.slug}`} className="after:absolute after:inset-0">{l.title}</Link></h3><Status value={l.status} tone={l.status === "complete" ? "good" : l.status ? "cyan" : "none"}>{l.status === "complete" ? "Complete" : l.status ? "Started" : "Not started"}</Status></div>
                    <p className="mt-0.5 text-label text-ink-3">{l.minutes} min · {num(l.xp)} XP</p>
                    <ul className="mt-2.5 list-disc space-y-1 pl-4 text-ink-2 marker:text-ink-3">{l.objectives.map((o: string) => <li key={o}><Inline>{o}</Inline></li>)}</ul></div>
                </li>))}</ol>
            </Region>
          </div>
          <aside className="space-y-7">
            <div><p className="mb-2 flex justify-between text-label"><span className="text-ink-3">Progress</span><span className="tabular-nums">{done} of {p.lessons.length}</span></p><Bar label="Lessons complete" value={done} max={p.lessons.length} tone={next ? "cyan" : "good"} />
              <Facts className="mt-3" rows={[["Level", words(p.level)], ["Subject", p.domain], ["Reading time", `${p.lessons.reduce((n: number, l: D) => n + l.minutes, 0)} min`], ["XP for lessons", num(p.lessons.reduce((n: number, l: D) => n + l.xp, 0))], ...(p.certification ? [["Certification", <span key="c">{p.certification}{gone && <span className="mt-1 block"><Retired /></span>}</span>] as [string, ReactNode]] : [])]} />
              {p.certification && <Link href={`/academy?tab=certifications&track=${slug}`} className="mt-3 inline-flex min-h-6 items-center text-label text-cyan underline underline-offset-3">Track this certification</Link>}</div>
            {before.length > 0 && <Links title="Helpful first" items={before} />}
            {after.length > 0 && <Links title="Leads to" items={after} />}
            {sources.length > 0 && <section><h2 className="text-head">Where to check the facts</h2><p className="mt-0.5 text-cap text-ink-3">Published references. The lessons are original and these bodies have not reviewed them.</p><ul className="mt-2">{sources.map((s) => <li key={s.url} className="border-b border-line py-2"><a href={s.url} target="_blank" rel="noopener noreferrer" className="group flex items-start justify-between gap-3 text-label"><span><span className="underline-offset-3 group-hover:underline">{s.label}</span><span className="block text-cap text-ink-3">{s.by} · opens {new URL(s.url).hostname}</span></span><ArrowUpRight size={14} aria-hidden className="mt-0.5 shrink-0 text-ink-3" /></a></li>)}</ul></section>}
          </aside>
        </div>); }}</Load>
    </Page>
  );
}
function Links({ title, items }: { title: string; items: D[] }) {
  return <section><h2 className="mb-1 text-head">{title}</h2><ul>{items.map((p) => <li key={p.slug} className="relative flex items-center justify-between gap-3 border-b border-line py-2 hover:bg-hover/40"><Link href={`/academy/${p.slug}`} className="min-w-0 text-label after:absolute after:inset-0">{p.title}</Link><span className="shrink-0 text-cap text-ink-3 tabular-nums">{p.done === p.lessons ? "Complete" : `${p.done} of ${p.lessons}`}</span></li>)}</ul></section>;
}
