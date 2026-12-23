"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { cx, words } from "@/lib/format";
import { Status, type Tone } from "../ui";
import { Progress, type D } from "./common";

const ROW = 92, BOX = 72;
interface Spot { p: D; col: number; y: number }
function layout(paths: D[]) {
  const by = new Map(paths.map((p) => [p.slug, p])), needs = (p: D) => (p.prerequisites as string[]).filter((s) => by.has(s)), depth = new Map<string, number>();
  const measure = (s: string, seen: string[] = []): number => { if (depth.has(s)) return depth.get(s)!; if (seen.includes(s)) return 0; const d = Math.max(-1, ...needs(by.get(s)!).map((x) => measure(x, [...seen, s]))) + 1; depth.set(s, d); return d; };
  paths.forEach((p) => measure(p.slug));
  const wanted = new Set(paths.flatMap(needs)), linked = paths.filter((p) => needs(p).length || wanted.has(p.slug)), alone = paths.filter((p) => !linked.includes(p));
  const cols: D[][] = []; linked.forEach((p) => (cols[depth.get(p.slug)!] ??= []).push(p));
  const at = new Map<string, number>(), place = () => { const tall = Math.max(...cols.map((c) => c.length)); cols.forEach((c) => c.forEach((p, i) => at.set(p.slug, ((i + 0.5) * tall) / c.length))); }; place();
  // Pull each path towards the ones it connects to, a few times, so the lines cross as little as possible.
  for (let k = 0; k < 8; k++) { const mid = (p: D) => { const n = [...needs(p), ...linked.filter((q) => needs(q).includes(p.slug)).map((q) => q.slug)].map((s) => at.get(s)!); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : at.get(p.slug)!; }; cols.forEach((c) => { const m = new Map(c.map((p) => [p, mid(p)])); c.sort((a, b) => m.get(a)! - m.get(b)!); }); place(); }
  const spots = new Map<string, Spot>(); cols.forEach((c, col) => c.forEach((p) => spots.set(p.slug, { p, col, y: at.get(p.slug)! * ROW })));
  // A line is left out when a longer route already says the same thing: A to C is implied by A to B to C.
  const under = (s: string, out = new Set<string>()) => { needs(by.get(s)!).forEach((x) => { if (!out.has(x)) { out.add(x); under(x, out); } }); return out; };
  return { spots, cols, alone, needs, by, height: Math.max(...cols.map((c) => c.length)) * ROW, edges: linked.flatMap((p) => needs(p).filter((s) => !needs(p).some((x) => x !== s && under(x).has(s))).map((s) => [s, p.slug] as const)) };
}
export function SkillTree({ paths }: { paths: D[] }) {
  const t = useMemo(() => layout(paths), [paths]), [on, setOn] = useState<string | null>(null), n = t.cols.length;
  const lit = useMemo(() => { if (!on) return null; const s = new Set([on]), up = (x: string) => t.edges.forEach(([a, b]) => { if (b === x && !s.has(a)) { s.add(a); up(a); } }), down = (x: string) => t.edges.forEach(([a, b]) => { if (a === x) { s.add(b); down(b); } }); up(on); down(on); return s; }, [on, t]);
  const state = (p: D): { tone: Tone; word: string } => p.done === p.lessons ? { tone: "good", word: "Complete" } : p.done || p.last_at ? { tone: "cyan", word: `${p.done} of ${p.lessons} lessons` } : t.needs(p).every((s) => { const x = t.by.get(s)!; return x.done === x.lessons; }) ? { tone: "none", word: "Ready to start" } : { tone: "none", word: "Has prerequisites" };
  const X = (col: number) => (col / n) * 100, W = 100 / n - 3.2;
  return (
    <div className="pt-3">
      <p className="mb-4 text-label text-ink-2"><span className="max-xl:hidden">Read from left to right. Each line runs from a path to one that builds on it; point at a path to trace its route.</span><span className="xl:hidden">Work down the stages. Each path builds on the ones named beneath it.</span></p>
      {/* A drawn map needs width. Smaller screens get the same stages as a list. */}
      <div className="relative max-xl:hidden" style={{ height: t.height }} onMouseLeave={() => setOn(null)}>
        <svg aria-hidden className="absolute inset-0 size-full" viewBox={`0 0 100 ${t.height}`} preserveAspectRatio="none">{t.edges.map(([a, b]) => { const p = t.spots.get(a)!, q = t.spots.get(b)!, x1 = X(p.col) + W, x2 = X(q.col), m = (x1 + x2) / 2 + (q.col - p.col - 1) * 0.6, hot = lit?.has(a) && lit.has(b), done = p.p.done === p.p.lessons; return <path key={a + b} d={`M${x1} ${p.y} C${m} ${p.y} ${m} ${q.y} ${x2} ${q.y}`} fill="none" vectorEffect="non-scaling-stroke" strokeWidth={hot ? 2 : 1.25} stroke={hot ? "var(--bf-cyan)" : done ? "var(--bf-good)" : "var(--bf-line-strong)"} opacity={lit && !hot ? 0.3 : 1} />; })}</svg>
        <ul>{[...t.spots.values()].map(({ p, col, y }) => { const s = state(p); return (
          <li key={p.slug} className="absolute" style={{ left: `${X(col)}%`, width: `${W}%`, top: y - BOX / 2, height: BOX }}>
            <Link href={`/academy/${p.slug}`} onMouseEnter={() => setOn(p.slug)} onFocus={() => setOn(p.slug)} onBlur={() => setOn(null)} className={cx("flex h-full flex-col justify-center gap-1 rounded-md border bg-canvas px-3 transition-[opacity,border-color] hover:border-ink-3", lit?.has(p.slug) ? "border-cyan" : "border-line-strong", lit && !lit.has(p.slug) && "opacity-45")}>
              <span className="line-clamp-2 text-label font-semibold leading-[17px]">{p.title}</span><Status tone={s.tone}><span className="text-cap">{s.word}</span></Status>
              {t.needs(p).length > 0 && <span className="sr-only">Builds on {t.needs(p).map((x) => t.by.get(x)!.title).join(" and ")}</span>}
            </Link>
          </li>); })}</ul>
      </div>
      <ol className="xl:hidden">{t.cols.map((c, i) => (
        <li key={i} className="mb-5"><h3 className="border-b border-line py-2 text-label font-medium text-ink-3">{i ? `Stage ${i + 1}` : "Start here"}</h3><ul>{c.map((p) => (
          <li key={p.slug} className="relative grid gap-3 border-b border-line py-3 hover:bg-hover/40 sm:grid-cols-[minmax(0,1fr)_180px]"><div><Link href={`/academy/${p.slug}`} className="font-semibold after:absolute after:inset-0">{p.title}</Link>{t.needs(p).length > 0 && <p className="text-label text-ink-3">Builds on {t.needs(p).map((x) => t.by.get(x)!.title).join(" and ")}</p>}</div><Progress p={p} /></li>))}</ul></li>))}</ol>
      {t.alone.length > 0 && <section className="mt-6"><h3 className="border-b border-line py-2 text-label font-medium text-ink-3">Stand-alone paths</h3><ul className="grid gap-x-8 sm:grid-cols-2">{t.alone.map((p) => <li key={p.slug} className="relative flex items-center justify-between gap-6 border-b border-line py-3 hover:bg-hover/40"><div className="min-w-0"><Link href={`/academy/${p.slug}`} className="text-label font-semibold after:absolute after:inset-0">{p.title}</Link><p className="text-cap text-ink-3">{words(p.level)}</p></div><Status tone={state(p).tone}>{state(p).word}</Status></li>)}</ul></section>}
    </div>
  );
}
