"use client";
import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useGet } from "@/lib/api";
import { day, plural } from "@/lib/format";
import { useParam } from "@/lib/params";
import { DeleteDialog, RecordDialog, today, type F } from "../record-form";
import { Button, Empty, IconButton, Load, Menu, Notice, Region, Status } from "../ui";
import { Progress, Retired, retirement, usePaths, type D } from "./common";

const code = (s?: string | null) => s?.toUpperCase().match(/\b[A-Z]{2}-?\d{3}\b/)?.[0].replace("-", "");
/** The study path for a certification: the linked one, or one whose exam code appears in the name, so a retirement notice is never missed. */
const pathFor = (c: D, paths: D[]) => paths.find((p) => p.slug === c.path_slug) ?? paths.find((p) => code(p.certification) && code(p.certification) === code(c.name)) ?? paths.find((p) => p.certification && c.name.toLowerCase().includes(p.certification.toLowerCase()));
const until = (d: string) => Math.round((+new Date(`${d}T12:00:00Z`) - +new Date(`${today()}T12:00:00Z`)) / 86_400_000);
const when = (d: string) => { const n = until(d); return n === 0 ? "today" : n > 0 ? `in ${plural(n, "day")}` : `${plural(-n, "day")} ago`; };

export function Certifications() {
  const q = useGet<{ items: D[] }>("/certifications?limit=200"), paths = usePaths(), [track, setTrack] = useParam("track"), [edit, setEdit] = useState<D | true | null>(null), [drop, setDrop] = useState<D | null>(null);
  const list = paths.data?.items ?? [], offered = list.filter((p) => p.certification || p.disclaimer), from = list.find((p) => p.slug === track), close = () => { setEdit(null); if (track) setTrack(null); };
  const fields: F[] = [{ name: "name", label: "Certification", required: true, default: from?.certification ?? from?.title ?? "" }, { name: "provider", label: "Provider", half: true }, { name: "status", label: "Status", type: "select", half: true, options: ["planned", "studying", "booked", "passed", "expired"], default: "planned" }, { name: "target_on", label: "Exam or target date", type: "date", half: true }, { name: "passed_on", label: "Passed on", type: "date", half: true }, { name: "expires_on", label: "Expires on", type: "date", half: true }, { name: "path_slug", label: "Study path", type: "select", half: true, blank: "None", options: list.map((p) => ({ value: p.slug, label: p.title })), default: from?.slug ?? "" }, { name: "notes", label: "Notes", type: "textarea", rows: 3, help: "Don’t store passwords or candidate numbers here." }];
  return (
    <Load q={q} rows={6}>{({ items }) => (
      <div className="space-y-8">
        <Region className="border-t-0" title="Your certifications" note="Entered by you. Nothing here is checked with the exam provider." flush actions={<Button small kind="primary" icon={Plus} onClick={() => setEdit(true)}>Add certification</Button>}>
          {items.length ? <ul>{items.map((c) => { const p = pathFor(c, list), gone = retirement(p?.disclaimer), open = !["passed", "expired"].includes(c.status), soon = c.expires_on && until(c.expires_on) <= 90; return (
            <li key={c.id} className="relative border-t border-line py-4"><div className="grid items-start gap-x-8 gap-y-2 md:grid-cols-[minmax(0,1fr)_150px_210px_auto]">
              <div className="min-w-0 max-md:pr-12"><p className="text-[15px] font-semibold leading-5 [overflow-wrap:anywhere]">{c.name}</p><p className="text-label text-ink-3">{c.provider}{p && <>{c.provider && " · "}<Link href={`/academy/${p.slug}`} className="text-cyan underline underline-offset-3">{p.title}</Link>, {p.done} of {plural(p.lessons, "lesson")}</>}</p>{c.notes && <p className="mt-1.5 whitespace-pre-wrap text-label text-ink-2 [overflow-wrap:anywhere]">{c.notes}</p>}</div>
              <div className="space-y-1"><Status value={c.status} />{gone && <div><Retired /></div>}</div>
              <dl className="space-y-0.5 text-label text-ink-2">{c.target_on && open && <div><dt className="inline text-ink-3">Target </dt><dd className="inline">{day(c.target_on)}, {when(c.target_on)}</dd></div>}{c.passed_on && <div><dt className="inline text-ink-3">Passed </dt><dd className="inline">{day(c.passed_on)}</dd></div>}{c.expires_on && <div className={soon ? "text-warn" : ""}><dt className={soon ? "inline" : "inline text-ink-3"}>{until(c.expires_on) < 0 ? "Expired " : "Expires "}</dt><dd className="inline">{day(c.expires_on)}, {when(c.expires_on)}</dd></div>}{!c.target_on && !c.passed_on && !c.expires_on && <div className="text-ink-3">No dates set</div>}</dl>
              <div className="max-md:absolute max-md:right-0 max-md:top-2"><Menu trigger={<IconButton small icon={MoreHorizontal} label={`Actions for ${c.name}`} />} items={[{ label: "Edit", icon: Pencil, onSelect: () => setEdit(c) }, { label: "Delete", icon: Trash2, danger: true, onSelect: () => setDrop(c) }]} /></div></div>
              {gone && <Notice tone="warn" title={open ? "You can no longer rely on sitting this exam" : "This exam has since been retired"}>{gone} Check the provider’s site for what is offered now.</Notice>}
              {p?.disclaimer && !gone && <details className="mt-2 text-label"><summary className="min-h-6 text-ink-3 hover:text-ink">About the study material</summary><p className="mt-1 max-w-[80ch] text-ink-2">{p.disclaimer}</p></details>}</li>); })}</ul>
            : <Empty title="No certifications yet">Add one you hold or are working towards. Target and expiry dates appear here so that they don’t surprise you.</Empty>}
        </Region>
        {offered.length > 0 && <Region title="Study paths for certifications and schemes" note="Original material that supports your revision. It contains no real exam questions." flush><ul>{offered.map((p) => { const gone = retirement(p.disclaimer); return (
          <li key={p.slug} className="grid gap-x-8 gap-y-3 border-t border-line py-4 lg:grid-cols-[minmax(0,1fr)_180px_76px]"><div className="min-w-0"><p className="flex flex-wrap items-center gap-x-3 font-semibold"><Link href={`/academy/${p.slug}`} className="hover:underline">{p.certification ?? p.title}</Link>{gone && <Retired />}</p>{gone && <p className="mt-1 text-label font-medium">{gone}</p>}<p className="mt-1 max-w-[88ch] text-label text-ink-2">{gone ? p.disclaimer.replace(gone, "").replace(/\s{2,}/g, " ") : p.disclaimer}</p></div><Progress p={p} /><div>{items.some((c) => pathFor(c, list)?.slug === p.slug) ? <Status tone="cyan">Tracking</Status> : <Button small onClick={() => setTrack(p.slug)}><span>Track<span className="sr-only"> {p.certification ?? p.title}</span></span></Button>}</div></li>); })}</ul></Region>}
        <RecordDialog open={!!edit || !!from} onClose={close} title={edit && edit !== true ? "Edit certification" : "Add certification"} submit={edit && edit !== true ? undefined : "Add certification"} path="/certifications" record={edit && edit !== true ? edit : null} refresh={["/certifications"]} fields={fields}>{from && retirement(from.disclaimer) && <div className="sm:col-span-2"><Notice tone="warn" title="This exam has been retired">{retirement(from.disclaimer)}</Notice></div>}</RecordDialog>
        <DeleteDialog open={!!drop} onClose={() => setDrop(null)} path={`/certifications/${drop?.id}`} what="certification" refresh={["/certifications"]} />
      </div>)}</Load>
  );
}
