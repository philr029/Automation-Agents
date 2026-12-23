"use client";
import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useGet } from "@/lib/api";
import { words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useNew } from "@/lib/params";
import { DeleteDialog, RecordDialog, type F } from "../record-form";
import { Button, Demo, Empty, IconButton, LinkButton, Load, Menu, Table } from "../ui";
import { SearchBox, useFilters } from "./shared";

const WATCH: F[] = [
  { name: "kind", label: "Match on", type: "select", half: true, options: [{ value: "vendor", label: "Vendor" }, { value: "product", label: "Product" }, { value: "cve", label: "CVE identifier" }, { value: "keyword", label: "Keyword" }] },
  { name: "value", label: "Value", required: true, half: true, help: "Vendor and CVE must match exactly. Product and keyword match part of the text." },
];
const SOFTWARE: F[] = [
  { name: "name", label: "Name", required: true, help: "Use the product name vendors use, for example Exchange Server." }, { name: "vendor", label: "Vendor", half: true }, { name: "version", label: "Version", half: true, help: "For your reference. Matching does not compare versions." },
  { name: "host", label: "Where it runs", half: true }, { name: "notes", label: "Notes", type: "textarea" },
];
const both = ["/watchlist", "/software", "/intel/advisories"];
export function Watchlist() {
  const can = useCan(), canDelete = useCan("records.delete") && can, [add, setAdd] = useNew(), [drop, setDrop] = useState<any>(null), q = useGet<{ items: any[] }>("/watchlist?limit=500");
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3"><p className="max-w-[68ch] text-ink-2">New advisories that match these words can trigger a workflow and appear under “Matches my software or watchlist”.</p>{can && <Button kind="primary" icon={Plus} onClick={() => setAdd(true)}>Add watchlist item</Button>}</div>
      <Load q={q}>{(d) => <Table label="Watchlist" rows={d.items} cols={[
        { key: "value", label: "Value", render: (r) => <span className={r.kind === "cve" ? "data" : ""}>{r.value}</span> }, { key: "kind", label: "Matches on", render: (r) => words(r.kind) },
        { key: "find", label: "Advisories", render: (r) => <LinkButton small kind="quiet" href={r.kind === "vendor" ? `/intel?vendor=${encodeURIComponent(r.value)}` : `/intel?q=${encodeURIComponent(r.value)}`} aria-label={`Show advisories for ${r.value}`}>Show</LinkButton> },
        { key: "menu", label: "Actions", num: true, render: (r) => canDelete && <IconButton icon={Trash2} label={`Remove ${r.value}`} onClick={() => setDrop(r)} /> },
      ]} empty={<Empty title="Nothing on your watchlist">Add vendors, products, CVE identifiers or keywords you want to follow.</Empty>} />}</Load>
      <RecordDialog open={add && can} onClose={() => setAdd(false)} title="Add watchlist item" path="/watchlist" fields={WATCH} refresh={both} />
      {drop && <DeleteDialog open onClose={() => setDrop(null)} path={`/watchlist/${drop.id}`} what="watchlist item" refresh={both}><p>Advisories will no longer be matched against “{drop.value}”.</p></DeleteDialog>}
    </>
  );
}
export function Software() {
  const can = useCan(), canDelete = useCan("records.delete") && can, [add, setAdd] = useNew(), [p, set] = useFilters(), s = p.get("find") ?? "", [edit, setEdit] = useState<any>(null), [drop, setDrop] = useState<any>(null);
  const q = useGet<{ items: any[] }>(`/software?limit=500${s ? `&q=${encodeURIComponent(s)}` : ""}`, { placeholderData: (x: any) => x });
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3"><SearchBox label="Search software" value={s} onChange={(v) => set({ find: v })} className="max-w-72" />{can && <Button kind="primary" icon={Plus} onClick={() => setAdd(true)}>Add software</Button>}</div>
      <p className="mb-1 max-w-[72ch] text-label text-ink-3">You keep this list by hand: BLACKFORGE does not scan anything. Advisories are matched by name only, so a match means “check this version”, not “you are vulnerable”.</p>
      <Load q={q}>{(d) => <Table label="Software inventory" rows={d.items} cols={[
        { key: "name", label: "Software", render: (r) => <span className="inline-flex flex-wrap items-center gap-2">{r.name}{r.is_demo && <Demo />}</span> }, { key: "vendor", label: "Vendor", hide: "sm" }, { key: "version", label: "Version" }, { key: "host", label: "Where it runs", hide: "md" },
        { key: "find", label: "Advisories", render: (r) => <LinkButton small kind="quiet" href={`/intel?q=${encodeURIComponent(r.name)}`} aria-label={`Search advisories for ${r.name}`}>Search</LinkButton> },
        { key: "menu", label: "Actions", num: true, render: (r) => can && <Menu trigger={<IconButton icon={MoreHorizontal} label={`Actions for ${r.name}`} />} items={[{ label: "Edit software", icon: Pencil, onSelect: () => setEdit(r) }, canDelete && { label: "Delete software", icon: Trash2, danger: true, onSelect: () => setDrop(r) }]} /> },
      ]} empty={s ? <Empty title="No software matches that search">Try part of the name, vendor or host.</Empty> : <Empty title="No software listed">Add the products you are responsible for, so new advisories can be matched to them.</Empty>} />}</Load>
      <RecordDialog open={(add && can) || !!edit} onClose={() => { setEdit(null); if (add) setAdd(false); }} title={edit ? "Edit software" : "Add software"} path="/software" fields={SOFTWARE} record={edit} refresh={both} />
      {drop && <DeleteDialog open onClose={() => setDrop(null)} path={`/software/${drop.id}`} what="software" refresh={both}><p>{drop.name} will be removed from the inventory and no longer matched against advisories.</p></DeleteDialog>}
    </>
  );
}
