"use client";
import { FileUp, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api, download, useGet, useRefresh, useSend, type ApiError } from "@/lib/api";
import { day, num, overdue, plural, today, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useParam } from "@/lib/params";
import { SEVERITY, Segments } from "../charts";
import { Markdown } from "../markdown";
import { DeleteDialog, RecordDialog, type F } from "../record-form";
import { Button, Demo, Empty, Facts, IconButton, LinkButton, Load, Menu, Notice, Page, Region, Status, Tab, Table, Tabs, useToast } from "../ui";
import { Checklist } from "./checklist";
import { STATUSES, assetFields, engagementFields, list, type Row } from "./fields";
import { Files, UploadButton } from "./files";
import { ImportFindings } from "./import";
import { Notes } from "../notes";

type List = { items: Row[]; total: number };
const TABS = ["overview", "scope", "authorisation", "checklist", "findings", "notes", "files"];
const NEXT: Record<string, { to: string; label: string }> = { planning: { to: "active", label: "Make active" }, active: { to: "reporting", label: "Move to reporting" }, reporting: { to: "complete", label: "Mark complete" }, complete: { to: "archived", label: "Archive" } };
const validity = (a: Row) => (a.valid_to < today() ? "Expired" : a.valid_from > today() ? "Not yet valid" : "Valid today");

export function Engagement({ id }: { id: string }) {
  const q = useGet<Row>(`/engagements/${id}`);
  return q.data ? <Detail e={q.data} /> : <Page title="Engagement" back={{ href: "/engagements", label: "Engagements" }}><Load q={q}>{() => null}</Load></Page>;
}
function Detail({ e }: { e: Row }) {
  const router = useRouter(), write = useCan(), remove = useCan("records.delete"), toast = useToast(); const [raw, setTab] = useParam("tab", "overview"), tab = TABS.includes(raw) ? raw : "overview"; const [edit, setEdit] = useState(false), [gone, setGone] = useState(false);
  const clients = useGet<List>(list("/clients")), projects = useGet<List>(list("/projects")), auths = useGet<List>(list(`/authorisations?engagement_id=${e.id}`)), findings = useGet<List>(list(`/findings?engagement_id=${e.id}`)), checks = useGet<List>(list(`/checklist?engagement_id=${e.id}`));
  const move = useSend<Row, { status: string }>("PATCH", `/engagements/${e.id}`, { refresh: ["/engagements", "/dashboard"], onSuccess: (r) => toast(`Engagement is now ${words(r.status).toLowerCase()}`) });
  const valid = auths.data?.items.some((a) => validity(a) === "Valid today"), next = NEXT[e.status], blocked = move.error?.status === 409;
  // Seven tabs do not fit on a phone. Bring the chosen one into view.
  useEffect(() => { document.querySelector('[role=tab][aria-selected=true]')?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [tab, findings.data?.total]);
  return (
    <Page back={{ href: "/engagements", label: "Engagements" }} title={e.name} sub={<span className="flex flex-wrap items-center gap-x-4 gap-y-1"><Status value={e.status} /><span>{e.client_name ?? "No client"}</span><span>{words(e.kind)}</span>{e.is_demo && <Demo />}</span>}
      actions={write && <>
        {next && <Button kind="primary" busy={move.isPending} onClick={() => move.mutate({ status: next.to })}>{next.label}</Button>}
        <Button icon={Pencil} onClick={() => setEdit(true)}>Edit</Button>
        <Menu trigger={<IconButton icon={MoreHorizontal} label="More actions" />} items={[...STATUSES.filter((s) => s !== e.status && s !== next?.to).map((s) => ({ label: `Set to ${words(s).toLowerCase()}`, onSelect: () => move.mutate({ status: s }) })), remove && { label: "Delete engagement", icon: Trash2, danger: true, onSelect: () => setGone(true) }]} />
      </>}>
      {move.error && <Notice tone="crit" title={blocked ? "This engagement is not active" : "The status was not changed"} action={blocked && tab !== "authorisation" && <Button small onClick={() => { move.reset(); setTab("authorisation"); }}>Go to authorisation</Button>}>{move.error.message}</Notice>}
      {!move.error && auths.data && !valid && ["planning", "active"].includes(e.status) && <Notice tone="warn" title="No authorisation is valid today" action={tab !== "authorisation" && <Button small onClick={() => setTab("authorisation")}>Go to authorisation</Button>}>{e.status === "active" ? "This engagement is active, but its recorded authorisation does not cover today. Pause work until it is renewed." : "An engagement can only be made active while a written authorisation is valid."}</Notice>}
      <Tabs value={tab} onChange={setTab} tabs={TABS.map((t) => ({ id: t, label: words(t), count: t === "findings" ? findings.data?.total : undefined }))}>
        <Tab id="overview"><Overview e={e} findings={findings.data} checks={checks.data} /></Tab>
        <Tab id="scope"><Scope id={e.id} /></Tab>
        <Tab id="authorisation"><Authorisation id={e.id} q={auths} /></Tab>
        <Tab id="checklist"><Checklist id={e.id} q={checks} methodology={e.methodology} /></Tab>
        <Tab id="findings"><FindingList e={e} q={findings} /></Tab>
        <Tab id="notes"><Notes type="engagement" id={e.id} /></Tab>
        <Tab id="files"><Files id={e.id} /></Tab>
      </Tabs>
      <RecordDialog open={edit} onClose={() => setEdit(false)} title="Edit engagement" path="/engagements" record={e} fields={engagementFields(clients.data?.items, projects.data?.items)} refresh={["/engagements"]} />
      <DeleteDialog open={gone} onClose={() => setGone(false)} path={`/engagements/${e.id}`} what="engagement" refresh={["/engagements"]} onDeleted={() => router.push("/engagements")}><p><strong className="text-ink">{e.name}</strong> and everything recorded under it are deleted: scope, authorisations, checklist, tasks and {findings.data ? plural(findings.data.total, "finding") : "findings"}, with their retests, plus its notes and its own files, including signed documents.</p><p>Registered evidence is kept. This can’t be undone. To keep the record, archive it instead.</p></DeleteDialog>
    </Page>
  );
}

/* --- Overview --- */
function Prose({ e, name, title, empty, note, first }: { e: Row; name: string; title: string; empty: string; note?: string; first?: boolean }) {
  const [edit, setEdit] = useState(false), write = useCan();
  return <Region className={first ? "border-t-0" : ""} title={title} note={note} actions={write && <Button small kind="quiet" icon={Pencil} aria-label={`${e[name] ? "Edit" : "Write"} ${title.toLowerCase()}`} onClick={() => setEdit(true)}>{e[name] ? "Edit" : "Write"}</Button>}>
    {e[name] ? <Markdown source={e[name]} /> : <p className="max-w-[60ch] text-ink-3">{empty}</p>}
    <RecordDialog open={edit} onClose={() => setEdit(false)} title={title} wide path="/engagements" record={e} refresh={["/engagements"]} fields={[{ name, label: title, type: "textarea", rows: 14, help: "Used in reports. Markdown is supported, including headings, lists, bold and links." }]} />
  </Region>;
}
function Overview({ e, findings, checks }: { e: Row; findings?: List; checks?: List }) {
  const open = findings?.items.filter((f) => ["open", "in_progress"].includes(f.status)) ?? [], done = checks?.items.filter((c) => ["done", "not_applicable"].includes(c.status)).length ?? 0;
  return (
    <div className="grid gap-x-10 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0"><Prose first e={e} name="objectives" title="Objectives" empty="Say what the client wants to learn or prove." /><Prose e={e} name="rules_of_engagement" title="Rules of engagement" empty="Record hours, stop conditions, contacts and anything that must not be touched." /><Prose e={e} name="executive_summary" title="Executive summary" note="Opens the security assessment report" empty="Not written yet. Until it is, the report opens with a count of findings instead." /></div>
      <aside className="min-w-0 max-xl:order-first"><Region className="border-t-0" title="Details"><Facts className="sm:grid-cols-2 xl:grid-cols-1" rows={[["Starts", day(e.starts_on)], ["Ends", <>{day(e.ends_on)}{overdue(e.ends_on) && ["planning", "active"].includes(e.status) && <span className="block text-warn">Past its end date</span>}</>], ["Methodology", words(e.methodology)], ["Checklist", !checks ? "–" : checks.total ? `${done} of ${checks.total} complete` : "Not started"], ["Open findings", findings ? num(open.length) : "–"], ["Created", day(e.created_at)]]} />
        <div className="mt-4 flex flex-wrap gap-2"><LinkButton small href={`/reports?new=1&template=security_assessment&subject=${e.id}`}>Generate report</LinkButton><LinkButton small href={`/engagements?tab=board&engagement=${e.id}`}>Open tasks on the board</LinkButton></div></Region></aside>
    </div>
  );
}

/* --- Scope --- */
const SCOPES: [string, string, ReactNode][] = [["in_scope", "In scope", "Nothing is in scope yet. List every system the client has agreed to."], ["excluded", "Excluded", "Nothing is excluded. Record systems that must not be touched, even if they are reachable."], ["inventory", "Inventory only", null]];
function Scope({ id }: { id: string }) {
  const q = useGet<List>(list(`/assets?engagement_id=${id}`)), write = useCan(), remove = useCan("records.delete"); const [edit, setEdit] = useState<Row | null>(null), [scope, setScope] = useState<string | null>(null), [gone, setGone] = useState<Row | null>(null);
  return (
    <>
      <Load q={q}>{({ items }) => <>{SCOPES.map(([key, label, empty]) => { const rows = items.filter((a) => a.scope === key); if (!rows.length && !empty) return null; return (
        <Region key={key} className={key === "in_scope" ? "border-t-0" : ""} title={`${label} (${rows.length})`} actions={write && key !== "inventory" && <Button small icon={Plus} onClick={() => setScope(key)}>{key === "excluded" ? "Add exclusion" : "Add asset"}</Button>}>
          <Table label={label} rows={rows} onRow={write ? setEdit : undefined} empty={<p className="pb-3 text-ink-3">{empty}</p>} cols={[{ key: "name", label: "Asset" }, { key: "identifier", label: "Address or identifier", render: (a) => <span className="data [overflow-wrap:anywhere]">{a.identifier ?? "–"}</span> }, { key: "kind", label: "Type", hide: "md", render: (a) => words(a.kind) }, { key: "criticality", label: "Criticality", hide: "sm", render: (a) => <Status value={a.criticality} /> }, { key: "owner", label: "Owner", hide: "lg" },
            ...(write && remove ? [{ key: "id", label: "Actions", className: "w-10 pr-0 text-right", render: (a: Row) => <span className="relative z-10"><IconButton small icon={Trash2} label={`Remove ${a.name}`} onClick={() => setGone(a)} /></span> }] : [])]} />
        </Region>); })}</>}</Load>
      <RecordDialog open={!!edit || !!scope} onClose={() => { setEdit(null); setScope(null); }} title={edit ? "Edit asset" : scope === "excluded" ? "Add exclusion" : "Add asset"} path="/assets" record={edit} fields={assetFields.map((f) => (f.name === "scope" ? { ...f, default: scope } : f))} extra={edit ? undefined : { engagement_id: id }} refresh={["/assets"]} />
      {gone && <DeleteDialog open onClose={() => setGone(null)} path={`/assets/${gone.id}`} what="asset" refresh={["/assets", "/findings"]}><p><strong className="text-ink">{gone.name}</strong></p><p>Findings on this asset are kept, but will no longer name it. This can’t be undone.</p></DeleteDialog>}
    </>
  );
}

/* --- Authorisation --- */
const authFields: F[] = [
  { name: "signatory_name", label: "Signed by", required: true, half: true, help: "The person with authority to approve the work" }, { name: "signatory_role", label: "Their role", half: true }, { name: "reference", label: "Document reference", half: true }, { name: "signed_on", label: "Signed on", type: "date", required: true, half: true },
  { name: "valid_from", label: "Valid from", type: "date", required: true, half: true }, { name: "valid_to", label: "Valid to", type: "date", required: true, half: true }, { name: "notes", label: "Notes", type: "textarea" },
];
function Authorisation({ id, q }: { id: string; q: { data?: List; error: Error | null; refetch: () => unknown } }) {
  const files = useGet<{ items: Row[] }>(`/files?entity_type=engagement&entity_id=${id}`), write = useCan(), remove = useCan("records.delete"), refresh = useRefresh(), toast = useToast(); const [edit, setEdit] = useState<Row | null | "new">(null), [gone, setGone] = useState<Row | null>(null);
  const name = (f: string) => files.data?.items.find((x) => x.id === f)?.original_name ?? "Signed document";
  return (
    <Region className="border-t-0" title="Written authorisation" actions={write && <Button small icon={Plus} onClick={() => setEdit("new")}>Record authorisation</Button>}>
      <p className="mb-3 max-w-[72ch] text-ink-2">Testing without permission can be a criminal offence. An engagement can only be made active while at least one record here covers today’s date. BLACKFORGE checks the dates; it cannot check that the document is genuine or that the signatory had the authority to sign.</p>
      <Load q={q} rows={3}>{({ items }) => items.length ? <ul>{items.map((a) => { const v = validity(a); return (
        <li key={a.id} className="grid gap-x-6 gap-y-3 border-t border-line py-4 md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0"><p className="flex flex-wrap items-center gap-x-4 gap-y-1"><strong className="font-medium">{a.signatory_name}</strong><Status tone={v === "Valid today" ? "good" : v === "Expired" ? "crit" : "warn"}>{v}</Status>{a.is_demo && <Demo />}</p>
            <p className="mt-1 text-label text-ink-2">{[a.signatory_role, a.reference].filter(Boolean).join(" · ") || "No role or reference recorded"}</p><p className="mt-1 text-label text-ink-2">Valid {day(a.valid_from)} to {day(a.valid_to)}. Signed {day(a.signed_on)}.</p>{a.notes && <p className="mt-1 max-w-[72ch] whitespace-pre-wrap text-label text-ink-2 [overflow-wrap:anywhere]">{a.notes}</p>}
            <p className="mt-2 text-label">{a.file_id ? <button type="button" className="min-h-6 text-left text-cyan underline underline-offset-2 [overflow-wrap:anywhere]" onClick={() => void download(a.file_id).catch((e: ApiError) => toast(e.message, "crit"))}>Download {name(a.file_id)}</button> : <span className="text-ink-3">No signed document attached</span>}</p></div>
          {write && <div className="flex items-start gap-1"><UploadButton label={a.file_id ? "Replace document" : "Upload signed document"} purpose="authorisation" engagement={id} onDone={async (f) => { await api(`/authorisations/${a.id}`, { method: "PATCH", body: { file_id: f.id } }); void refresh("/authorisations"); }} /><IconButton small icon={Pencil} label={`Edit authorisation from ${a.signatory_name}`} onClick={() => setEdit(a)} />{remove && <IconButton small icon={Trash2} label={`Delete authorisation from ${a.signatory_name}`} onClick={() => setGone(a)} />}</div>}
        </li>); })}</ul> : <Empty title="No authorisation recorded">Record who signed, when, and the dates it covers. Then attach the signed document.</Empty>}</Load>
      <RecordDialog open={!!edit} onClose={() => setEdit(null)} title={edit === "new" ? "Record authorisation" : "Edit authorisation"} description={edit === "new" ? "Attach the signed document once the record is saved." : undefined} path="/authorisations" record={edit === "new" ? null : edit} fields={authFields} extra={edit === "new" ? { engagement_id: id } : undefined} refresh={["/authorisations"]} submit={edit === "new" ? "Save authorisation" : undefined} />
      {gone && <DeleteDialog open onClose={() => setGone(null)} path={`/authorisations/${gone.id}`} what="authorisation" refresh={["/authorisations"]}><p>The record signed by <strong className="text-ink">{gone.signatory_name}</strong> is deleted.{gone.file_id && " Its document stays under Files."} This can’t be undone.</p></DeleteDialog>}
    </Region>
  );
}

/* --- Findings --- */
function FindingList({ e, q }: { e: Row; q: { data?: List; error: Error | null; refetch: () => unknown } }) {
  const write = useCan(); const [importing, setImporting] = useState(false);
  return (
    <Region className="border-t-0" title="Findings" actions={<>{write && <Button small icon={FileUp} onClick={() => setImporting(true)}>Import findings</Button>}{write && <LinkButton small icon={Plus} href={`/findings?new=1&engagement=${e.id}`}>Add finding</LinkButton>}<LinkButton small kind="quiet" href={`/reports?new=1&template=findings&subject=${e.id}`}>Generate findings report</LinkButton></>}>
      <Load q={q}>{({ items, total }) => items.length ? <div className="grid gap-x-10 gap-y-6 xl:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0"><Table label="Findings" rows={items} href={(f) => `/findings/${f.id}`} cols={[{ key: "title", label: "Finding" }, { key: "severity", label: "Severity", render: (f) => <Status value={f.severity} /> }, { key: "status", label: "Status", hide: "sm", render: (f) => <Status value={f.status} /> }, { key: "cvss_score", label: "CVSS", num: true, hide: "md", render: (f) => (f.cvss_score == null ? "–" : Number(f.cvss_score).toFixed(1)) }, { key: "due_on", label: "Due", hide: "md", render: (f) => <span className={overdue(f.due_on) && ["open", "in_progress"].includes(f.status) ? "whitespace-nowrap text-warn" : "whitespace-nowrap"}>{day(f.due_on)}</span> }]} />{total > items.length && <p className="py-3 text-label text-ink-3">Showing {num(items.length)} of {num(total)}. The Findings page lists them all.</p>}</div>
        <div className="max-xl:order-first"><Segments label="Findings by severity" data={[...SEVERITY.map((s) => ({ name: s.key, color: s.color, value: items.filter((f) => f.severity === s.key).length })), { name: "info", color: "var(--bf-text-3)", value: items.filter((f) => f.severity === "info").length }]} /></div>
      </div> : <Empty title="No findings yet">Add them as you confirm them, or import a CSV or JSON export from an existing report.</Empty>}</Load>
      {importing && <ImportFindings id={e.id} name={e.name} onClose={() => setImporting(false)} />}
    </Region>
  );
}
