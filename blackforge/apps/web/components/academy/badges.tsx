"use client";
import { cx, day } from "@/lib/format";
import { Load, Region, Status } from "../ui";
import { useSummary, type D } from "./common";

export function Badges() {
  const q = useSummary();
  return <Load q={q}>{(s) => { const got = s.achievements.filter((a: D) => a.earned_at).length; return (
    <Region className="border-t-0" title={`${got} of ${s.achievements.length} earned`} note="Badges are awarded when the work is recorded. Nobody can add one by hand." flush>
      <ul className="grid sm:grid-cols-2 sm:gap-x-8 xl:grid-cols-3">{s.achievements.map((a: D) => (
        <li key={a.key} className="flex items-start justify-between gap-4 border-b border-line py-4">
          <div className="min-w-0"><p className={cx("text-[15px] font-semibold leading-5", !a.earned_at && "text-ink-2")}>{a.name}</p><p className="mt-0.5 text-label text-ink-2">{a.description}</p></div>
          <div className="shrink-0 text-right"><Status tone={a.earned_at ? "good" : "none"}>{a.earned_at ? "Earned" : "Not yet"}</Status>{a.earned_at && <p className="text-cap text-ink-3">{day(a.earned_at)}</p>}</div>
        </li>))}</ul>
    </Region>); }}</Load>;
}
