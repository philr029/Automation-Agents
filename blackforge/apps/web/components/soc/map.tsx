"use client";
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from "d3-force";
import { Maximize, Minus, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Empty, IconButton, Input, LinkButton, Load, Status, toneOf } from "@/components/ui";
import { useGet } from "@/lib/api";
import { cx, plural, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { ENTITY, useUrl } from "./shared";

interface Node { id: string; label: string; kind: string; severity?: string; href?: string }
interface Graph { nodes: Node[]; edges: { from: string; to: string }[] }
type Placed = Node & SimulationNodeDatum & { degree: number };
const MAX = 80, W = 960, H = 580, PLURAL: Record<string, string> = { users: "Accounts", source_ips: "Source addresses", hosts: "Hosts", countries: "Countries", targets: "Targets", alert: "Alerts" };
const kindName = (k: string) => PLURAL[k] ?? words(k), short = (s: string, n = 24) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const hue: Record<string, string> = { crit: "var(--bf-crit)", warn: "var(--bf-warn)", violet: "var(--bf-violet)", cyan: "var(--bf-cyan)", good: "var(--bf-good)", none: "var(--bf-text-3)" };

/** Shape says what a node is, so colour is only ever a second cue. */
function Glyph({ kind, r, fill, stroke }: { kind: string; r: number; fill: string; stroke: string }) {
  const p = { fill, stroke, strokeWidth: 1.75 };
  if (kind === "alert") return <path d={`M0 ${-r - 1}L${r + 1} 0L0 ${r + 1}L${-r - 1} 0Z`} {...p} />;
  if (kind === "hosts") return <rect x={-r} y={-r} width={r * 2} height={r * 2} rx={1.5} {...p} />;
  if (kind === "targets") return <path d={`M0 ${r + 1}L${r + 1} ${-r}L${-r - 1} ${-r}Z`} {...p} />;
  if (kind === "source_ips") return <path d={`M0 ${-r - 1}L${r + 1} ${r}L${-r - 1} ${r}Z`} {...p} />;
  if (kind === "countries") return <path d={`M${-r} 0L${-r / 2} ${-r}H${r / 2}L${r} 0L${r / 2} ${r}H${-r / 2}Z`} {...p} />;
  return <circle r={r} {...p} />;
}
const Key = ({ kind }: { kind: string }) => <svg width="14" height="14" viewBox="-8 -8 16 16" aria-hidden className="shrink-0"><Glyph kind={kind} r={5} fill="var(--bf-raised)" stroke="var(--bf-text-2)" /></svg>;

const radius = (n: Placed) => 5 + Math.min(6, Math.sqrt(n.degree) * 1.5);
/** Keeps the best-connected nodes and lays them out completely before drawing, so nothing on screen ever drifts. */
function arrange(g: Graph) {
  const degree: Record<string, number> = {}; for (const e of g.edges) { degree[e.from] = (degree[e.from] ?? 0) + 1; degree[e.to] = (degree[e.to] ?? 0) + 1; }
  const nodes: Placed[] = g.nodes.map((n) => ({ ...n, degree: degree[n.id] ?? 0 })).sort((a, b) => b.degree - a.degree || a.id.localeCompare(b.id)).slice(0, MAX), keep = new Set(nodes.map((n) => n.id));
  const edges = g.edges.filter((e) => keep.has(e.from) && keep.has(e.to));
  forceSimulation(nodes).force("link", forceLink<Placed, any>(edges.map((e) => ({ source: e.from, target: e.to }))).id((n) => n.id).distance(62).strength(0.55)).force("charge", forceManyBody().strength(-230).distanceMax(420)).force("x", forceX(W / 2).strength(0.05)).force("y", forceY(H / 2).strength(0.1)).force("hit", forceCollide(20)).force("center", forceCenter(W / 2, H / 2)).stop().tick(320);
  return { nodes, edges, at: new Map(nodes.map((n) => [n.id, n])) };
}
const fit = (nodes: Placed[], u: number) => { const xs = nodes.map((n) => n.x!), ys = nodes.map((n) => n.y!), x0 = Math.min(...xs) - 60 - 110 * u, x1 = Math.max(...xs) + 40 + 150 * u, y0 = Math.min(...ys) - 40, y1 = Math.max(...ys) + 45, k = Math.min(1.6, W / (x1 - x0), H / (y1 - y0)); return { k, x: W / 2 - (k * (x0 + x1)) / 2, y: H / 2 - (k * (y0 + y1)) / 2 }; };

export function EntityMap() {
  const q = useGet<Graph>("/entity-map"), can = useCan();
  return <Load q={q} rows={9}>{(g) => g.nodes.length ? <View g={g} /> : <Empty title="Nothing to map yet" action={can && <LinkButton href="/soc?tab=logs&new=1">Import logs</LinkButton>}>The map links alerts that name the same account, address or host. Dismissed alerts are left out.</Empty>}</Load>;
}
function View({ g }: { g: Graph }) {
  const [u, setU] = useState(1);
  const url = useUrl(), sel = url.get("entity"), pick = (id: string | null) => url.set({ entity: id }), laid = useMemo(() => arrange(g), [g]), home = useMemo(() => fit(laid.nodes, u), [laid, u]);
  const [v, setV] = useState(home), [over, setOver] = useState<string | null>(null), [find, setFind] = useState(""), box = useRef<HTMLDivElement>(null), touch = useRef(new Map<number, { x: number; y: number }>()), moved = useRef(false);
  useEffect(() => setV(home), [home]);
  // The drawing shrinks to fit narrow screens, so names and shapes are enlarged by up to 2.4 times to stay readable.
  useEffect(() => { const el = box.current; if (!el) return; const o = new ResizeObserver(() => setU(Math.min(2.4, Math.max(1, W / Math.max(1, el.clientWidth))))); o.observe(el); return () => o.disconnect(); }, []);
  const near = useMemo(() => { const m = new Map<string, Set<string>>(); for (const e of g.edges) { (m.get(e.from) ?? m.set(e.from, new Set()).get(e.from)!).add(e.to); (m.get(e.to) ?? m.set(e.to, new Set()).get(e.to)!).add(e.from); } return m; }, [g]);
  const all = useMemo(() => new Map(g.nodes.map((n) => [n.id, n])), [g]), node = all.get(sel), linked = node ? [...(near.get(sel) ?? [])].map((id) => all.get(id)!).filter(Boolean) : [];
  const focus = over ?? (node ? sel : null), lit = focus ? new Set([focus, ...(near.get(focus) ?? [])]) : null;
  const zoom = (f: number, cx = W / 2, cy = H / 2) => setV((o) => { const k = Math.min(4, Math.max(0.35, o.k * f)), s = k / o.k; return { k, x: cx - (cx - o.x) * s, y: cy - (cy - o.y) * s }; });
  // Plain scrolling still scrolls the page; zooming needs Ctrl or a pinch. React's wheel listener is passive, so this one is attached by hand.
  useEffect(() => { const el = box.current; if (!el) return; const f = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const r = el.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * 0.004), ((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H); }; el.addEventListener("wheel", f, { passive: false }); return () => el.removeEventListener("wheel", f); }, []);
  const unit = () => W / (box.current?.clientWidth || W);
  const move = (e: React.PointerEvent) => {
    const t = touch.current, was = t.get(e.pointerId); if (!was) return; const now = { x: e.clientX, y: e.clientY }, other = [...t].find(([id]) => id !== e.pointerId)?.[1];
    if (Math.hypot(now.x - was.x, now.y - was.y) < 3 && !moved.current) return;
    if (!moved.current) { moved.current = true; box.current?.setPointerCapture(e.pointerId); }
    t.set(e.pointerId, now);
    if (other) { const r = box.current!.getBoundingClientRect(), d = (p: { x: number; y: number }) => Math.hypot(p.x - other.x, p.y - other.y); zoom(d(now) / Math.max(1, d(was)), (((now.x + other.x) / 2 - r.left) / r.width) * W, (((now.y + other.y) / 2 - r.top) / r.height) * H); }
    else { const u = unit(); setV((o) => ({ ...o, x: o.x + (now.x - was.x) * u, y: o.y + (now.y - was.y) * u })); }
  };
  const up = (e: React.PointerEvent) => { touch.current.delete(e.pointerId); setTimeout(() => { if (!touch.current.size) moved.current = false; }); };
  const key = (e: React.KeyboardEvent) => { const pan: Record<string, [number, number]> = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }; if (pan[e.key]) setV((o) => ({ ...o, x: o.x + pan[e.key][0], y: o.y + pan[e.key][1] })); else if (e.key === "+" || e.key === "=") zoom(1.25); else if (e.key === "-") zoom(0.8); else if (e.key === "0") setV(home); else if (e.key === "Escape") pick(null); else return; e.preventDefault(); };
  // Best-connected names win; a name that would cover another, or a shape, waits until it is zoomed in, hovered or selected.
  const named = useMemo(() => {
    const big = Math.sqrt(u), size = (12 * u) / Math.max(0.75, v.k), taken = laid.nodes.map((n) => ({ id: n.id, x0: n.x! - (9 * big) / Math.sqrt(v.k), x1: n.x! + (9 * big) / Math.sqrt(v.k), y0: n.y! - (8 * big) / Math.sqrt(v.k), y1: n.y! + (8 * big) / Math.sqrt(v.k) })), out: { n: Placed; x: number; y: number; size: number; anchor: "start" | "end" | "middle" }[] = [];
    for (const n of [...laid.nodes].sort((a, b) => +(b.id === focus) - +(a.id === focus) || b.degree - a.degree)) {
      if (lit ? !lit.has(n.id) : n.kind === "alert") continue;
      const gap = ((radius(n) + 5) * big) / Math.sqrt(v.k), wide = short(n.label).length * size * 0.56, spots = [{ x: n.x! + gap, y: n.y! + size / 3, anchor: "start" as const, x0: n.x! + gap }, { x: n.x! - gap, y: n.y! + size / 3, anchor: "end" as const, x0: n.x! - gap - wide }, { x: n.x!, y: n.y! - gap, anchor: "middle" as const, x0: n.x! - wide / 2 }, { x: n.x!, y: n.y! + gap + size * 0.7, anchor: "middle" as const, x0: n.x! - wide / 2 }].map((s) => ({ ...s, id: n.id, x1: s.x0 + wide, y0: s.y - size * 0.85, y1: s.y + size * 0.25 }));
      const b = spots.find((s) => !taken.some((t) => t.id !== n.id && s.x0 < t.x1 && s.x1 > t.x0 && s.y0 < t.y1 && s.y1 > t.y0)) ?? (n.id === focus ? spots[0] : null); if (!b) continue;
      taken.push(b); out.push({ n, x: b.x, y: b.y, size, anchor: b.anchor });
    }
    return out;
  }, [laid, v.k, focus, u]);
  const kinds = [...new Set(g.nodes.map((n) => n.kind))], groups = kinds.filter((k) => k !== "alert").map((k) => [k, g.nodes.filter((n) => n.kind === k && n.label.toLowerCase().includes(find.toLowerCase())).sort((a, b) => (near.get(b.id)?.size ?? 0) - (near.get(a.id)?.size ?? 0))] as const).filter(([, l]) => l.length);
  return (
    <div className="grid gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section aria-label="Map" className="min-w-0 max-sm:order-2">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><ul className="flex flex-wrap gap-x-4 gap-y-1">{kinds.map((k) => <li key={k} className="flex items-center gap-1.5 text-cap text-ink-2"><Key kind={k} />{kindName(k)}</li>)}</ul><span className="flex"><IconButton icon={Minus} label="Zoom out" onClick={() => zoom(0.8)} /><IconButton icon={Plus} label="Zoom in" onClick={() => zoom(1.25)} /><IconButton icon={Maximize} label="Fit the whole map" onClick={() => setV(home)} /></span></div>
        <div ref={box} tabIndex={0} role="group" aria-label={`Map of ${plural(laid.nodes.length, "node")}. Arrow keys move it, plus and minus zoom. The list has the same information.`} onKeyDown={key} onPointerDown={(e) => { if (e.button === 0) touch.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); }} onPointerMove={move} onPointerUp={up} onPointerCancel={up} className="cursor-grab touch-pan-y select-none overflow-hidden border-y border-line active:cursor-grabbing sm:touch-none">
          <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" aria-hidden>
            <g transform={`translate(${v.x} ${v.y}) scale(${v.k})`}>
              {laid.edges.map((e, i) => { const a = laid.at.get(e.from)!, b = laid.at.get(e.to)!, on = focus === e.from || focus === e.to; return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={on ? "var(--bf-text-2)" : "var(--bf-line-strong)"} strokeWidth={(on ? 1.5 : 1) / v.k} opacity={lit && !on ? 0.2 : 0.9} />; })}
              {laid.nodes.map((n) => { const r = radius(n), alert = n.kind === "alert", on = n.id === sel, tone = alert ? hue[toneOf(n.severity)] : "var(--bf-text-2)"; return (
                <g key={n.id} data-node={n.id} transform={`translate(${n.x} ${n.y})`} opacity={lit && !lit.has(n.id) ? 0.22 : 1} className="cursor-pointer" onPointerEnter={(e) => e.pointerType === "mouse" && setOver(n.id)} onPointerLeave={() => setOver(null)} onClick={() => { if (!moved.current) pick(on ? null : n.id); }}>
                  <circle r={Math.max(r + 4, (14 * u) / v.k)} fill="transparent" /><g transform={`scale(${Math.sqrt(u) / Math.sqrt(v.k)})`}>{on && <circle r={r + 6} fill="none" stroke="var(--bf-cyan)" strokeWidth={2} />}<Glyph kind={n.kind} r={r} fill={alert ? `color-mix(in srgb, ${tone} 45%, var(--bf-canvas))` : "var(--bf-raised)"} stroke={tone} /></g>
                </g>); })}
              {/* Labels are drawn last so that lines and shapes never cover them. */}
              {named.map(({ n, x, y, size, anchor }) => <text textAnchor={anchor} key={n.id} pointerEvents="none" x={x} y={y} fontSize={size} fill={n.id === focus ? "var(--bf-text)" : "var(--bf-text-2)"} stroke="var(--bf-canvas)" strokeWidth={(3.5 * u) / v.k} strokeLinejoin="round" paintOrder="stroke" fontWeight={n.id === focus ? 600 : 400}>{short(n.label)}</text>)}
            </g>
          </svg>
        </div>
        <p className="mt-2 text-cap text-ink-3">{g.nodes.length > laid.nodes.length ? `Showing the ${laid.nodes.length} best connected of ${g.nodes.length}. The list has all of them. ` : ""}A line means an alert names that account, address or host. It doesn’t show cause. Names that would overlap are hidden until you zoom in or select them. Hold Ctrl and scroll to zoom.</p>
      </section>
      <section aria-label="Entities" className="min-w-0">
        {node ? <div><div className="flex items-start justify-between gap-3 border-b border-line pb-3"><div className="min-w-0"><p className="flex items-center gap-1.5 text-cap text-ink-3"><Key kind={node.kind} />{ENTITY[node.kind] ?? words(node.kind)}</p><h2 className={cx("text-title [overflow-wrap:anywhere]", node.kind !== "alert" && "font-mono !text-[15px]")}>{node.label}</h2></div><Button small onClick={() => pick(null)}>Back to list</Button></div>
          <h3 className="mb-1 mt-4 text-cap font-medium text-ink-3">{node.kind === "alert" ? "Names" : `Named by ${plural(linked.length, "alert")}`}</h3>
          <ul className="lg:max-h-[380px] lg:overflow-y-auto">{linked.map((n) => <li key={n.id} className="relative flex items-center justify-between gap-3 border-b border-line py-2 last:border-0 hover:bg-hover/50">{n.kind === "alert" ? <><Link href={`/soc/alerts/${n.id.slice(6)}`} className="min-w-0 text-label font-medium after:absolute after:inset-0">{n.label}</Link><Status value={n.severity} /></> : <button type="button" onClick={() => pick(n.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left after:absolute after:inset-0"><Key kind={n.kind} /><span className="data min-w-0 [overflow-wrap:anywhere]">{n.label}</span></button>}</li>)}</ul>
          <div className="mt-4">{node.kind === "alert" ? <LinkButton href={`/soc/alerts/${node.id.slice(6)}`}>Open alert</LinkButton> : <LinkButton href={`/soc?status=all&entity=${encodeURIComponent(node.id)}`}>Filter alerts by this {(ENTITY[node.kind] ?? words(node.kind)).toLowerCase()}</LinkButton>}</div>
        </div> : <><Input type="search" aria-label="Find an entity" placeholder="Find an account, address or host" value={find} onChange={(e) => setFind(e.target.value)} />
          <div className="mt-3 max-h-72 overflow-y-auto lg:max-h-[520px]">{groups.length ? groups.map(([k, l]) => <div key={k} className="mb-4"><h2 className="mb-1 flex items-center gap-1.5 text-cap font-medium text-ink-3"><Key kind={k} />{kindName(k)}</h2><ul>{l.map((n) => <li key={n.id}><button type="button" onClick={() => pick(n.id)} onPointerEnter={() => setOver(n.id)} onPointerLeave={() => setOver(null)} className="flex min-h-8 w-full items-center justify-between gap-3 rounded-sm text-left hover:bg-hover/60 pointer-coarse:min-h-11"><span className="data min-w-0 [overflow-wrap:anywhere]">{n.label}</span><span className="shrink-0 pr-1 text-cap text-ink-3">{plural(near.get(n.id)?.size ?? 0, "alert")}</span></button></li>)}</ul></div>) : <p className="text-label text-ink-3">Nothing matches that search.</p>}</div></>}
      </section>
    </div>
  );
}
