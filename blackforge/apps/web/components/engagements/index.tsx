"use client";
import { MoreHorizontal, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useDeferredValue, useRef, useState } from "react";
import { useGet } from "@/lib/api";
import { day, num, overdue, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useNew, useParam } from "@/lib/params";
import { DeleteDialog, RecordDialog, type F } from "../record-form";
import { Button, Demo, Empty, IconButton, Input, Load, Menu, Page, Select, Status, Tab, Table, Tabs, type Col } from "../ui";
import { Board } from "./board";
import { STATUSES, clientFields, engagementFields, list, projectFields, useFilter, type Row } from "./fields";

const NEW: Record<string, string> = { engagements: "New engagement", board: "New task", clients: "New client", projects: "New project" };
export function Engagements() {
  const [raw, setTab] = useParam("tab", "engagements"), tab = raw in NEW ? raw : "engagements"; const [open, setOpen] = useNew(), write = useCan();
  return (
    <Page title="Engagements" sub="Plan the work, record who authorised it and keep every finding with its scope." actions={write && <Button kind="primary" icon={Plus} onClick={() => setOpen(true)}>{NEW[tab]}</Button>}>
      <Tabs value={tab} onChange={setTab} tabs={[{ id: "engagements", label: "Engagements" }, { id: "board", label: "Board" }, { id: "clients", label: "Clients" }, { id: "projects", label: "Projects" }]}>
        <Tab id="engagements"><EngagementList adding={open && write} setAdding={setOpen} /></Tab>
        <Tab id="board"><Board adding={open && write} setAdding={setOpen} /></Tab>
        <Tab id="clients"><Simple key="clients" path="/clients" what="client" fields={clientFields} adding={open && write} setAdding={setOpen} empty="Add the organisations you work for. Engagements can then be filtered and reported by client."
          warn="Engagements for this client are kept, but they will no longer name a client." cols={[{ key: "contact_name", label: "Contact", hide: "sm" }, { key: "contact_email", label: "Email", hide: "md", className: "[overflow-wrap:anywhere]" }]} /></Tab>
        <Tab id="projects"><Simple key="projects" path="/projects" what="project" fields={projectFields} adding={open && write} setAdding={setOpen} empty="A project groups related engagements and gives the board a filter."
          warn="Tasks on this project are deleted with it. Engagements are kept." cols={[{ key: "status", label: "Status", render: (r) => <Status value={r.status} /> }, { key: "description", label: "Description", hide: "md", className: "max-w-md text-ink-2" }]} /></Tab>
      </Tabs>
    </Page>
  );
}

function EngagementList({ adding, setAdding }: { adding: boolean; setAdding: (o: boolean) => void }) {
  const router = useRouter(), path = usePathname(), saved = useRef<string | null>(null); const [status, setStatus] = useFilter("status"), [client, setClient] = useFilter("client"); const [text, setText] = useState(""), term = useDeferredValue(text.trim().toLowerCase());
  const q = useGet<{ items: Row[]; total: number }>(list("/engagements")), clients = useGet<{ items: Row[] }>(list("/clients")), projects = useGet<{ items: Row[] }>(list("/projects"));
  const wanted = status.split(",").filter(Boolean);
  const close = () => { const id = saved.current; saved.current = null; if (!id) return setAdding(false); window.history.replaceState(null, "", path); router.push(`/engagements/${id}`); };
  return (
    <>
      <div className="mb-2 grid gap-2 sm:flex sm:flex-wrap">
        <label className="relative sm:w-64"><span className="sr-only">Search engagements</span><Search size={15} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3" /><Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search name or client" className="pl-8" /></label>
        <Select aria-label="Status" className="sm:w-44" value={status} onChange={(e) => setStatus(e.target.value || null)} blank="Any status" options={[...STATUSES, ...(wanted.length > 1 ? [{ value: status, label: wanted.map(words).join(", ") }] : [])]} />
        <Select aria-label="Client" className="sm:w-56" value={client} onChange={(e) => setClient(e.target.value || null)} blank="Any client" options={(clients.data?.items ?? []).map((c) => ({ value: c.id, label: c.name }))} />
      </div>
      <Load q={q}>{({ items, total }) => { const rows = items.filter((e) => (!wanted.length || wanted.includes(e.status)) && (!client || e.client_id === client) && (!term || `${e.name} ${e.client_name ?? ""}`.toLowerCase().includes(term)));
        return <><Table label="Engagements" rows={rows} href={(r) => `/engagements/${r.id}`} empty={items.length ? <Empty title="No engagements match">Change or clear the filters above.</Empty> : <Empty title="No engagements yet">An engagement holds the scope, authorisation, findings and report for one piece of work. Create one to start.</Empty>} cols={[
          { key: "name", label: "Engagement", render: (r) => <span className="inline-flex flex-wrap items-center gap-2">{r.name}{r.is_demo && <Demo />}</span> },
          { key: "client_name", label: "Client", hide: "md" }, { key: "kind", label: "Type", hide: "lg", render: (r) => words(r.kind) }, { key: "status", label: "Status", render: (r) => <Status value={r.status} /> },
          { key: "starts_on", label: "Starts", hide: "lg", render: (r) => <span className="whitespace-nowrap">{day(r.starts_on)}</span> },
          { key: "ends_on", label: "Ends", hide: "sm", render: (r) => <span className="whitespace-nowrap">{day(r.ends_on)}{overdue(r.ends_on) && ["planning", "active"].includes(r.status) && <span className="block text-cap text-warn">Past its end date</span>}</span> },
        ]} />{total > items.length && <p className="py-3 text-label text-ink-3">Showing the newest {num(items.length)} of {num(total)}. Older engagements are found with the search box in the header.</p>}</>; }}</Load>
      <RecordDialog open={adding} onClose={close} title="New engagement" description="It starts in planning. Making it active needs a written authorisation that is valid that day." path="/engagements" fields={engagementFields(clients.data?.items, projects.data?.items)} refresh={["/engagements"]} onSaved={(r) => { saved.current = r.id; }} submit="Create engagement" />
    </>
  );
}

/** Clients and projects: the same short list with edit and delete. */
function Simple({ path, what, fields, cols, adding, setAdding, empty, warn }: { path: string; what: string; fields: F[]; cols: Col<Row>[]; adding: boolean; setAdding: (o: boolean) => void; empty: string; warn: string }) {
  const q = useGet<{ items: Row[] }>(list(path)), write = useCan(), remove = useCan("records.delete"); const [edit, setEdit] = useState<Row | null>(null), [gone, setGone] = useState<Row | null>(null);
  const refresh = [path, "/engagements", "/tasks"];
  return (
    <>
      <Load q={q}>{({ items }) => <Table label={words(`${what}s`)} rows={items} onRow={write ? setEdit : undefined} empty={<Empty title={`No ${what}s yet`}>{empty}</Empty>} cols={[
        { key: "name", label: "Name", render: (r) => <span className="inline-flex flex-wrap items-center gap-2">{r.name}{r.is_demo && <Demo />}</span> }, ...cols,
        ...(write ? [{ key: "id", label: "Actions", className: "w-10 pr-0 text-right", render: (r: Row) => <span className="relative z-10"><Menu trigger={<IconButton icon={MoreHorizontal} small label={`Actions for ${r.name}`} />} items={[{ label: "Edit", icon: Pencil, onSelect: () => setEdit(r) }, remove && { label: "Delete", icon: Trash2, danger: true, onSelect: () => setGone(r) }]} /></span> }] : []),
      ]} />}</Load>
      <RecordDialog open={adding || !!edit} onClose={() => { if (edit) setEdit(null); else setAdding(false); }} title={edit ? `Edit ${what}` : `New ${what}`} path={path} record={edit} fields={fields} refresh={refresh} submit={edit ? undefined : `Create ${what}`} />
      {gone && <DeleteDialog open onClose={() => setGone(null)} path={`${path}/${gone.id}`} what={what} refresh={refresh}><p><strong className="text-ink">{gone.name}</strong></p><p>{warn} This can’t be undone.</p></DeleteDialog>}
    </>
  );
}
