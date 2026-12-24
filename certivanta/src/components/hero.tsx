"use client";
import { useRef, useState } from "react";
import { Ring } from "./ring";
import { Status } from "./ui";
const items = [["MFA on every cloud service", false], ["Firewall on every device", true], ["Updates applied within 14 days", true]] as const;
/** A small working model of the readiness score. It uses made-up answers for a made-up firm. */
export function Hero() {
  const [on, set] = useState<boolean[]>(items.map((x) => x[1])), box = useRef<HTMLDivElement>(null), blockers = on.filter((x) => !x).length;
  const segments = Array.from({ length: 40 }, (_, i) => ({ id: String(i), state: i < 3 ? (on[i] ? ("met" as const) : ("blocker" as const)) : i < 6 ? ("partial" as const) : i < 9 ? ("open" as const) : ("met" as const) })), score = Math.round((segments.reduce((t, s) => t + (s.state === "met" ? 1 : s.state === "partial" ? 0.5 : 0), 0) / 37) * 100);
  const tilt = (e: React.PointerEvent) => { if (e.pointerType !== "mouse" || matchMedia("(prefers-reduced-motion: reduce)").matches) return; const r = box.current!.getBoundingClientRect(); box.current!.style.setProperty("--ry", `${((e.clientX - r.left) / r.width - 0.5) * 14}deg`); box.current!.style.setProperty("--rx", `${(0.5 - (e.clientY - r.top) / r.height) * 14}deg`); };
  return <div className="mx-auto w-full max-w-md" onPointerMove={tilt} onPointerLeave={() => { box.current?.style.setProperty("--ry", "0deg"); box.current?.style.setProperty("--rx", "0deg"); }}>
    <div ref={box} className="pop grid grid-cols-1 place-items-center"><Ring draw size={360} segments={segments} label={`${score}% complete. ${blockers ? `${blockers} blockers, not ready` : "No blockers"}`}><p className="font-display text-[clamp(3rem,2rem+4vw,4.6rem)] font-semibold leading-none tracking-tighter tabular-nums">{score}%</p><p aria-live="polite" className={`mt-2 font-medium ${blockers ? "text-ink-danger" : "text-ink-success"}`}>{blockers ? `${blockers} ${blockers === 1 ? "blocker" : "blockers"}: not ready` : "No blockers"}</p></Ring></div>
    <fieldset className="mt-5"><legend className="small mb-1">Try it: fictional 40-person firm</legend>{items.map(([l], i) => <label key={l} className="flex min-h-12 items-center justify-between gap-4 border-b"><span className="flex items-center gap-3 font-display font-medium"><input type="checkbox" checked={on[i]} onChange={() => set(on.map((x, j) => (j === i ? !x : x)))} />{l}</span><Status tone={on[i] ? "good" : "bad"}>{on[i] ? "Met" : "Blocker"}</Status></label>)}</fieldset></div>;
}
