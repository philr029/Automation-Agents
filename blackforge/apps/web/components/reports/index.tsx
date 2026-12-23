"use client";
import { Download, Plus, Printer, Trash2 } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { download, useGet, useSend } from "@/lib/api";
import { bytes, time, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useParam } from "@/lib/params";
import { DeleteDialog } from "../record-form";
import { Button, Dialog, Empty, Field, IconButton, Input, LinkButton, Load, Notice, Page, Region, Select, Status, Tab, Table, Tabs, useToast } from "../ui";
import { FORMATS, NOUN, aNoun, noun, previewPath, subjectName, useSubjects, useTemplates, type Report, type Row, type Template } from "./data";
import { ReportView } from "./view";

const href = (o: Record<string, string | undefined>) => { const s = new URLSearchParams(Object.entries(o).filter((e): e is [string, string] => !!e[1])).toString(); return s ? `/reports?${s}` : "/reports"; };
export function Reports() {
  const router = useRouter(), path = usePathname(), write = useCan(); const [raw, setTab] = useParam("tab", "generated"), tab = ["templates", "preview"].includes(raw) ? raw : "generated"; const [open] = useParam("new"), [template] = useParam("template"), [subject] = useParam("subject"); const templates = useTemplates();
  const close = () => router.replace(tab === "preview" ? href({ tab, template, subject }) : tab === "generated" ? path : href({ tab }), { scroll: false });
  return (
    <Page title="Reports" sub="Built only from what is recorded here. Read the preview before sending." actions={write && <Button kind="primary" icon={Plus} onClick={() => router.replace(href({ tab: tab === "generated" ? undefined : tab, new: "1", ...(tab === "preview" ? { template, subject } : {}) }), { scroll: false })}>Generate report</Button>}>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "generated", label: "Generated" }, { id: "templates", label: "Templates" }, { id: "preview", label: "Preview" }]}>
        <Tab id="generated"><Generated /></Tab>
        <Tab id="templates"><Load q={templates} rows={8}>{({ items }) => <ul>{items.map((t) => <li key={t.key} className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line py-3.5"><div className="min-w-0 flex-1 basis-72"><h2 className="text-head">{t.name}</h2><p className="text-label text-ink-2">{t.description}</p></div><p className="text-cap text-ink-3 sm:w-44">{t.needs ? `About one ${noun(t.needs)}` : "Covers the workspace"}</p><div className="flex gap-1.5"><LinkButton small href={href({ tab: "preview", template: t.key })} aria-label={`Preview ${t.name}`}>Preview</LinkButton>{write && <LinkButton small kind="quiet" scroll={false} replace href={href({ tab: "templates", new: "1", template: t.key })} aria-label={`Generate ${t.name}`}>Generate</LinkButton>}</div></li>)}</ul>}</Load></Tab>
        <Tab id="preview"><Load q={templates}>{({ items }) => <Preview templates={items} />}</Load></Tab>
      </Tabs>
      {open === "1" && write && templates.data && <Generate templates={templates.data.items} template={template} subject={subject} onClose={close} onDone={() => router.replace(path, { scroll: false })} />}
    </Page>
  );
}
function Generated() {
  const q = useGet<{ items: Row[] }>("/reports", { refetchInterval: (x) => ((x.state.data as { items: Row[] } | undefined)?.items.some((r) => r.status === "queued" || r.status === "running") ? 2000 : false) }), templates = useTemplates(), write = useCan(), remove = useCan("records.delete"), toast = useToast(); const [gone, setGone] = useState<Row | null>(null);
  return (
    <>
      <Load q={q}>{({ items }) => <Table label="Generated reports" rows={items} empty={<Empty title="No reports yet" action={<LinkButton href={href({ tab: "templates" })}>Browse templates</LinkButton>}>Choose a template, check the preview, then generate a file you can download.</Empty>} cols={[
        { key: "title", label: "Report", render: (r) => <>{r.title}<span className="block text-cap font-normal text-ink-3">{templates.data?.items.find((t) => t.key === r.template)?.name ?? words(r.template)}</span></> }, { key: "format", label: "Format", hide: "sm", render: (r) => words(r.format) },
        { key: "status", label: "Status", render: (r) => <div aria-live="polite"><Status value={r.status}>{r.status === "complete" ? "Ready" : r.status === "running" ? "Generating" : undefined}</Status>{r.error && <span className="mt-0.5 block max-w-64 text-cap text-crit [overflow-wrap:anywhere]">{r.error}</span>}{r.status === "complete" && !r.file_id && <span className="mt-0.5 block text-cap text-ink-3">The file has been deleted</span>}</div> },
        { key: "size_bytes", label: "Size", num: true, hide: "md", render: (r) => bytes(r.size_bytes) }, { key: "created_at", label: "Requested", hide: "md", render: (r) => <span className="whitespace-nowrap">{time(r.created_at)}</span> },
        { key: "id", label: "Actions", className: "pr-0 text-right", render: (r) => <span className="inline-flex">{r.status === "complete" && r.file_id && <IconButton small icon={Download} label={`Download ${r.title} (${words(r.format)})`} onClick={() => void download(r.file_id).catch((e) => toast(e.message, "crit"))} />}{write && remove && <IconButton small icon={Trash2} label={`Delete ${r.title} (${words(r.format)})`} onClick={() => setGone(r)} />}</span> },
      ]} />}</Load>
      {gone && <DeleteDialog open onClose={() => setGone(null)} path={`/reports/${gone.id}`} what="report" refresh={["/reports", "/usage", "/dashboard"]}><p><strong className="text-ink [overflow-wrap:anywhere]">{gone.title}</strong> and its file are deleted. The records it was built from are not affected. This can’t be undone.</p></DeleteDialog>}
    </>
  );
}
/** Which report, and about what. Changing the template clears a subject of the wrong kind. */
function Pickers({ templates, template, subject, onChange, stacked }: { templates: Template[]; template: string; subject: string; onChange: (template: string, subject: string) => void; stacked?: boolean }) {
  const t = templates.find((x) => x.key === template), q = useSubjects(t?.needs), items = q.data?.items ?? [];
  const known = !subject || items.some((s) => s.id === subject);
  return <><Field label="Template" required className={stacked ? "" : "sm:w-72"}>{(p) => <Select {...p} value={t ? template : ""} blank={t ? undefined : "Choose a template"} onChange={(e) => onChange(e.target.value, templates.find((x) => x.key === e.target.value)?.needs === t?.needs ? subject : "")} options={templates.map((x) => ({ value: x.key, label: x.name }))} />}</Field>
    {t?.needs && <Field label={NOUN[t.needs]} required className={stacked ? "" : "min-w-0 sm:w-96"} error={q.error ? q.error.message : q.data && !known ? "The linked record no longer exists. Choose another." : undefined} help={q.data && !items.length ? `There is nothing to report on yet. Add ${aNoun(t.needs)} first.` : undefined}>{(p) => <Select {...p} value={known ? subject : ""} disabled={!q.data} blank={q.data ? "Choose one" : "Loading"} onChange={(e) => onChange(template, e.target.value)} options={items.map((s) => ({ value: s.id, label: subjectName(s) }))} />}</Field>}</>;
}
function Preview({ templates }: { templates: Template[] }) {
  const router = useRouter(), write = useCan(); const [template] = useParam("template"), [subject] = useParam("subject"); const t = templates.find((x) => x.key === template), ready = !!t && (!t.needs || !!subject); const q = useGet<Report>(ready ? previewPath(template, t.needs ? subject : null) : null, { staleTime: 0 }); const target = { template, subject: t?.needs ? subject : undefined };
  let body: ReactNode = <Empty title={t ? `Choose ${aNoun(t.needs!)}` : "Choose a template"}>The content appears here as it stands now. Nothing is saved until you generate a file.</Empty>;
  if (ready) body = <Load q={q} rows={10}>{(r) => <div className="max-w-[960px]"><ReportView r={r} contents /></div>}</Load>;
  return <Region className="border-t-0"><div className="mb-6 flex flex-wrap items-end gap-3 border-b border-line pb-5 max-sm:[&>*]:w-full"><Pickers templates={templates} template={template} subject={subject} onChange={(a, b) => router.replace(href({ tab: "preview", template: a, subject: b }), { scroll: false })} />{ready && <LinkButton icon={Printer} href={`/reports/print?${new URLSearchParams({ template, ...(target.subject ? { subject } : {}) })}`}>Print view</LinkButton>}{ready && write && <LinkButton scroll={false} replace href={href({ tab: "preview", new: "1", ...target })}>Generate a file</LinkButton>}</div>{body}</Region>;
}
function Generate({ templates, template: t0, subject: s0, onClose, onDone }: { templates: Template[]; template: string; subject: string; onClose: () => void; onDone: () => void }) {
  const [template, setTemplate] = useState(templates.some((t) => t.key === t0) ? t0 : ""), [subject, setSubject] = useState(s0), [format, setFormat] = useState("pdf"), [typed, setTyped] = useState<string | null>(null); const toast = useToast();
  const t = templates.find((x) => x.key === template), subjects = useSubjects(t?.needs), chosen = subjects.data?.items.find((s) => s.id === subject); const auto = t ? (chosen ? `${t.name}: ${chosen.name ?? chosen.label ?? subjectName(chosen)}` : t.name).slice(0, 300) : "", title = typed ?? auto, ready = !!t && !!title.trim() && (!t.needs || !!chosen);
  const m = useSend<Row, Record<string, unknown>>("POST", "/reports", { refresh: ["/reports", "/dashboard"], onSuccess: () => { toast("Report requested. It is listed under Generated.", "cyan"); onDone(); } });
  return (
    <Dialog open onClose={onClose} title="Generate report" description="The file is made in the background from the records as they are now." footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" form="generate-report" busy={m.isPending} disabled={!ready}>Generate report</Button></>}>
      <form id="generate-report" className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready) m.mutate({ title: title.trim(), template, format, ...(t!.needs ? { subject_id: subject } : {}) }); }}>
        <Pickers stacked templates={templates} template={template} subject={subject} onChange={(a, b) => { setTemplate(a); setSubject(b); }} />{t && <p className="-mt-2 text-cap text-ink-3">{t.description}</p>}
        <Field label="Title" required>{(p) => <Input {...p} value={title} maxLength={300} onChange={(e) => setTyped(e.target.value)} />}</Field>
        <fieldset><legend className="mb-1.5 text-label font-medium">Format</legend><div className="grid gap-1">{FORMATS.map((f) => <label key={f.value} className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-hover pointer-coarse:min-h-11"><input type="radio" name="format" value={f.value} checked={format === f.value} onChange={() => setFormat(f.value)} className="mt-0.5 size-4 accent-[var(--bf-cyan)]" /><span><span className="block text-label">{f.label}</span><span className="block text-cap text-ink-3">{f.help}</span></span></label>)}</div></fieldset>
        {m.error && <Notice tone="crit" title="The report was not requested">{m.error.message}</Notice>}
      </form>
    </Dialog>
  );
}
