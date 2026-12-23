"use client";
import Link from "next/link";
import { useGet } from "@/lib/api";
import { cx, num, plural, words } from "@/lib/format";
import { useParam } from "@/lib/params";
import { Heatmap } from "../charts";
import { LinkButton, Load, Region, Select, Strip } from "../ui";
import { Progress, Retired, retirement, usePaths, useSummary, type D } from "./common";
import { SkillTree } from "./tree";

const DOMAINS = ["Foundations", "Administration", "Cloud", "Defence", "Governance", "Certification"];
export function Learn() {
  const s = useSummary(), paths = usePaths(), due = useGet<{ items: unknown[] }>("/learn/flashcards/due", { staleTime: 30_000 });
  const [view, setView] = useParam("view", "list"), [domain, setDomain] = useParam("domain");
  return (
    <>
      <Load q={s} rows={6}>{(d) => <Summary d={d} due={due.data?.items.length ?? 0} lessons={paths.data?.items.reduce((n, p) => n + p.lessons, 0)} paths={paths.data?.items ?? []} />}</Load>
      <Load q={paths} rows={10}>{({ items }) => (
        <Region className="mt-8" title={`${items.length} paths`} note="Do them in any order. Prerequisites are advice, not locks." flush actions={<>
          {view === "list" && <Select aria-label="Subject" value={domain} onChange={(e) => setDomain(e.target.value || null)} blank="All subjects" options={DOMAINS.filter((x) => items.some((p) => p.domain === x))} className="w-40" />}
          <div role="group" aria-label="View" className="flex rounded-md border border-line-strong p-0.5">{[["list", "List"], ["tree", "Skill tree"]].map(([id, label]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={cx("h-7 rounded-sm px-2.5 text-label pointer-coarse:h-10", view === id ? "bg-hover font-medium text-ink" : "text-ink-3 hover:text-ink")}>{label}</button>)}</div>
        </>}>
          {view === "tree" ? <SkillTree paths={items} /> : DOMAINS.filter((x) => (!domain || x === domain) && items.some((p) => p.domain === x)).map((x) => (
            <section key={x} className="mb-6"><h3 className="border-b border-line py-2 text-label font-medium text-ink-3">{x}</h3><ul>{items.filter((p) => p.domain === x).map((p) => <Row key={p.slug} p={p} />)}</ul></section>))}
        </Region>)}</Load>
    </>
  );
}
function Row({ p }: { p: D }) {
  return (
    <li className="relative grid items-center gap-x-8 gap-y-3 border-b border-line py-3.5 hover:bg-hover/40 md:grid-cols-[minmax(0,1fr)_180px_200px]">
      <div className="min-w-0"><p className="flex flex-wrap items-center gap-x-3 text-[15px] font-semibold leading-5"><Link href={`/academy/${p.slug}`} className="after:absolute after:inset-0">{p.title}</Link>{retirement(p.disclaimer) && <Retired />}</p><p className="mt-0.5 max-w-[80ch] text-label text-ink-2">{p.summary}</p></div>
      <p className="text-label text-ink-3">{words(p.level)} · {p.minutes} min · {num(p.xp)} XP</p>
      <Progress p={p} />
    </li>
  );
}
function Summary({ d, due, lessons, paths }: { d: D; due: number; lessons?: number; paths: D[] }) {
  const part = paths.filter((p) => p.done && p.done < p.lessons).sort((a, b) => String(b.last_at).localeCompare(String(a.last_at)))[0], fresh = paths.find((p) => !p.done && p.prerequisites.every((s: string) => { const x = paths.find((y) => y.slug === s); return !x || x.done === x.lessons; }));
  const studied = d.days.filter((x: D) => x.minutes || x.xp).length, minutes = d.days.reduce((n: number, x: D) => n + x.minutes, 0), xp = d.days.reduce((n: number, x: D) => n + x.xp, 0), c = d.continue;
  const next = c ? { href: `/academy/${c.path_slug}/${c.lesson_slug}`, title: c.title, sub: c.path_title, go: "Continue lesson" } : part ? { href: `/academy/${part.slug}`, title: `Carry on with ${part.title}`, sub: `${part.done} of ${part.lessons} lessons complete.`, go: "Open path" } : fresh && { href: `/academy/${fresh.slug}`, title: `Start ${d.totals.lessons ? "" : "with "}${fresh.title}`, sub: fresh.summary, go: "Open path" };
  return (
    <div className="grid gap-x-10 gap-y-7 xl:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0 space-y-6">
        {next && <section className="flex flex-wrap items-center justify-between gap-4"><div className="min-w-0"><h2 className="text-label font-medium text-ink-3">{c ? "In progress" : "Next"}</h2><p className="mt-1 text-[20px] font-semibold leading-[26px]">{next.title}</p><p className="mt-0.5 max-w-[64ch] text-label text-ink-2">{next.sub}</p></div><LinkButton kind="primary" href={next.href}>{next.go}</LinkButton></section>}
        <Strip items={[
          { label: `Total XP, level ${d.level}`, value: num(d.xp), note: `${num(d.needed - d.into)} more to level ${d.level + 1}` },
          { label: "Day streak", value: d.streak, note: d.studied_today ? "Studied today" : d.streak ? "Study today to keep it" : "Study today to start one" },
          { label: "Cards due", value: due >= 60 ? "60+" : due, note: due ? "Ready to review" : "Nothing due today", href: "/academy?tab=review" },
          { label: "Lessons complete", value: d.totals.lessons, note: lessons ? `Of ${lessons}` : undefined },
        ]} />
      </div>
      <section className="border-line max-xl:border-t max-xl:pt-4 xl:border-l xl:pl-8"><h2 className="mb-3 text-head">Last 12 weeks</h2>
        <div className="flex flex-wrap items-start gap-x-6 gap-y-3 xl:block"><Heatmap days={d.days} label={`Study over the last 12 weeks: active on ${plural(studied, "day")}, ${num(minutes)} minutes logged and ${num(xp)} XP earned`} />
          <p className="text-cap text-ink-3 xl:mt-3">Active on {plural(studied, "day")}<br />{num(minutes)} minutes logged, {num(xp)} XP earned</p></div></section>
    </div>
  );
}
