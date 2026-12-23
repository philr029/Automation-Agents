"use client";
import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useGet } from "@/lib/api";
import { cx, day, num, words } from "@/lib/format";
import { DeleteDialog, RecordDialog, today } from "../record-form";
import { Button, Empty, IconButton, Load, Menu, Notice, Region, Table } from "../ui";
import type { D } from "./common";

const zero = (b: D) => ({ ...b, ...("rooms_completed" in b && b.rooms_completed === null ? { rooms_completed: 0 } : {}), ...("points" in b && b.points === null ? { points: 0 } : {}) });
export function External() {
  const q = useGet<{ items: D[] }>("/external-progress?limit=500"), [edit, setEdit] = useState<D | true | null>(null), [drop, setDrop] = useState<D | null>(null);
  return (
    <>
      <Notice title="Entered by hand, not synced">BLACKFORGE does not connect to TryHackMe, Hack The Box or any other platform. These figures are only as current as your last entry, and they earn no XP here.</Notice>
      <Load q={q}>{({ items }) => {
        const older = (e: D) => items.slice(items.indexOf(e) + 1).find((x) => x.platform === e.platform && (x.handle ?? "") === (e.handle ?? "")), latest = items.filter((e, i) => items.findIndex((x) => x.platform === e.platform && (x.handle ?? "") === (e.handle ?? "")) === i);
        const change = (e: D, k: string) => { const o = older(e), n = o ? e[k] - o[k] : 0; return n ? <span className="ml-1.5 text-cap text-ink-3">{n > 0 ? "+" : "−"}{num(Math.abs(n))}</span> : null; };
        return items.length ? <div className="space-y-8">
          <Region title="Latest" flush actions={<Button small kind="primary" icon={Plus} onClick={() => setEdit(true)}>Record progress</Button>}>
            <ul className={cx("grid gap-x-10", latest.length > 1 && "md:grid-cols-2")}>{latest.map((e) => <li key={e.id} className="border-t border-line py-4"><div className="flex flex-wrap items-baseline justify-between gap-x-4"><p className="text-[15px] font-semibold">{words(e.platform)}{e.handle && <span className="ml-2 text-label font-normal text-ink-3 [overflow-wrap:anywhere]">{e.handle}</span>}</p><p className="text-cap text-ink-3">As of {day(e.recorded_on)}</p></div><dl className="mt-3 flex flex-wrap gap-x-10 gap-y-3">{[["Rooms or machines", num(e.rooms_completed)], ["Points", num(e.points)], ["Rank", e.rank || "–"]].map(([k, v]) => <div key={k}><dt className="text-cap text-ink-3">{k}</dt><dd className="text-[20px] font-medium leading-7 tabular-nums [overflow-wrap:anywhere]">{v}</dd></div>)}</dl></li>)}</ul></Region>
          <Region title="All entries" flush><Table label="Progress entries" rows={items} cols={[
            { key: "platform", label: "Platform", render: (e) => <>{words(e.platform)}<span className="block text-cap font-normal text-ink-3 sm:hidden">{day(e.recorded_on)}</span></> }, { key: "recorded_on", label: "Recorded", hide: "sm", render: (e) => <span className="whitespace-nowrap">{day(e.recorded_on)}</span> }, { key: "handle", label: "Handle", hide: "md" },
            { key: "rooms_completed", label: "Completed", num: true, render: (e) => <>{num(e.rooms_completed)}{change(e, "rooms_completed")}</> }, { key: "points", label: "Points", num: true, hide: "sm", render: (e) => <>{num(e.points)}{change(e, "points")}</> }, { key: "notes", label: "Notes", hide: "lg", className: "max-w-72 text-ink-2 [overflow-wrap:anywhere]" },
            { key: "act", label: "Actions", render: (e) => <Menu trigger={<IconButton small icon={MoreHorizontal} label={`Actions for the entry of ${day(e.recorded_on)}`} />} items={[{ label: "Edit", icon: Pencil, onSelect: () => setEdit(e) }, { label: "Delete", icon: Trash2, danger: true, onSelect: () => setDrop(e) }]} /> },
          ]} /></Region></div>
          : <Empty title="No progress recorded" action={<Button kind="primary" icon={Plus} onClick={() => setEdit(true)}>Record progress</Button>}>Copy your totals from the platform’s profile page now and then. Two entries are enough to show how far you have moved.</Empty>; }}</Load>
      <RecordDialog open={!!edit} onClose={() => setEdit(null)} title={edit === true ? "Record progress" : "Edit entry"} submit={edit === true ? "Record progress" : undefined} path="/external-progress" record={edit === true ? null : edit} refresh={["/external-progress"]} before={zero} fields={[{ name: "platform", label: "Platform", type: "select", half: true, options: [{ value: "tryhackme", label: "TryHackMe" }, { value: "hackthebox", label: "Hack The Box" }, { value: "other", label: "Another platform" }] }, { name: "recorded_on", label: "As of", type: "date", required: true, half: true, default: today() }, { name: "handle", label: "Your handle", half: true }, { name: "rank", label: "Rank or tier", half: true }, { name: "rooms_completed", label: "Rooms or machines completed", type: "number", half: true, min: 0, default: 0 }, { name: "points", label: "Points", type: "number", half: true, min: 0, default: 0 }, { name: "notes", label: "Notes", type: "textarea", rows: 3 }]} />
      <DeleteDialog open={!!drop} onClose={() => setDrop(null)} path={`/external-progress/${drop?.id}`} what="entry" refresh={["/external-progress"]} />
    </>
  );
}
