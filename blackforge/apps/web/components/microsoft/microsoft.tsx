"use client";
import { FlaskConical, MoreHorizontal, Trash2, Upload } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useGet, useSend } from "@/lib/api";
import { time } from "@/lib/format";
import { useCan } from "@/lib/me";
import { useNew, useParam } from "@/lib/params";
import { DeleteDialog } from "../record-form";
import { Button, Dialog, Empty, IconButton, Load, Menu, Notice, Page, Select, Tab, Tabs, useToast } from "../ui";
import { Overview } from "./dashboard";
import { History } from "./history";
import { ImportDialog } from "./import";
import { Permissions } from "./permissions";
import { Recommendations } from "./recommendations";
import { originLabel, shortLabel, type Snapshot, type SnapshotRow } from "./shared";

const TABS = [{ id: "dashboard", label: "Dashboard" }, { id: "recommendations", label: "Recommendations" }, { id: "history", label: "History" }, { id: "permissions", label: "Future connection" }];
export function Microsoft() {
  const [raw, setTab] = useParam("tab", "dashboard"), tab = TABS.some((t) => t.id === raw) ? raw : "dashboard", [pick, setPick] = useParam("snapshot"), [create, setCreate] = useNew(), [drop, setDrop] = useState<SnapshotRow | null>(null), [ask, setAsk] = useState(false), can = useCan(), canDelete = useCan("records.delete") && can, toast = useToast(), qc = useQueryClient();
  // The tab row scrolls sideways on a phone, so bring the open tab into view.
  useEffect(() => { const el = document.querySelector<HTMLElement>('main [role="tab"][data-state="active"]'), row = el?.closest<HTMLElement>('[role="tablist"]'); if (el && row) row.scrollLeft = el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2; }, [tab]);
  const list = useGet<{ items: SnapshotRow[] }>("/microsoft/snapshots"), rows = list.data?.items ?? [], chosen = rows.find((r) => r.id === pick) ?? rows.find((r) => r.origin === "import") ?? rows[0], snap = useGet<Snapshot>(chosen ? `/microsoft/snapshots/${chosen.id}` : null);
  const synth = useSend<{ id: string }>("POST", "/microsoft/synthetic", { refresh: ["/microsoft/snapshots"], onSuccess: (r) => { setPick(r.id); setAsk(false); toast("Synthetic snapshot created. It describes no real organisation.", "cyan"); } });
  const none = <Empty title="Nothing to show yet" action={can && <div className="flex flex-wrap gap-2"><Button kind="primary" icon={Upload} onClick={() => setCreate(true)}>Import reports</Button><Button icon={FlaskConical} onClick={() => setAsk(true)}>Create synthetic data</Button></div>}>Import reports you have exported from your own tenant, or explore with a made-up one.</Empty>;
  return (
    <Page title="Microsoft security" sub="Identity, device and policy posture from reports you provide." actions={can && <><Button icon={FlaskConical} onClick={() => setAsk(true)}>Create synthetic data</Button><Button kind="primary" icon={Upload} onClick={() => setCreate(true)}>Import reports</Button></>}>
      <Notice title="No Microsoft tenant is connected">BLACKFORGE has never contacted Microsoft for this workspace, and will not unless you explicitly approve a connection. Everything here comes from files you upload or from synthetic data.</Notice>
      <Tabs value={tab} onChange={setTab} tabs={TABS}>
        {["dashboard", "recommendations"].includes(tab) && chosen && <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2"><Select aria-label="Snapshot" className="w-full max-w-md" value={chosen.id} onChange={(e) => setPick(e.target.value)} options={rows.map((r) => ({ value: r.id, label: `${shortLabel(r)}, ${time(r.created_at)}` }))} /><p className="flex-1 text-label text-ink-2">{originLabel(chosen)}{chosen.is_demo && ". No real organisation or person is represented"}</p>{canDelete && <Menu trigger={<IconButton icon={MoreHorizontal} label="Snapshot actions" />} items={[{ label: "Delete snapshot", icon: Trash2, danger: true, onSelect: () => setDrop(chosen) }]} />}</div>}
        <Tab id="dashboard"><Load q={list}>{() => chosen ? <Load q={snap} rows={10}>{(s) => <Overview s={s} />}</Load> : none}</Load></Tab>
        <Tab id="recommendations"><Load q={list}>{() => chosen ? <Load q={snap} rows={8}>{(s) => <Recommendations key={s.id} s={s} />}</Load> : none}</Load></Tab>
        <Tab id="history"><Load q={list}>{(d) => d.items.length ? <History rows={d.items} open={(id) => { const u = new URLSearchParams({ snapshot: id }); window.history.pushState(null, "", `/microsoft?${u}`); }} remove={canDelete ? setDrop : undefined} /> : none}</Load></Tab>
        <Tab id="permissions"><Permissions /></Tab>
      </Tabs>
      {create && can && <ImportDialog onClose={() => setCreate(false)} onDone={(id) => { window.history.replaceState(null, "", `/microsoft?snapshot=${id}`); }} />}
      <Dialog open={ask} onClose={() => setAsk(false)} title="Create synthetic data" footer={<><Button onClick={() => setAsk(false)}>Cancel</Button><Button kind="primary" busy={synth.isPending} onClick={() => synth.mutate({})}>Create synthetic data</Button></>}><div className="space-y-3 text-ink-2"><p>This makes a snapshot of an invented tenant with random but realistic gaps, so you can learn the page. It is marked Demo everywhere, and so are findings created from it.</p>{synth.error && <Notice tone="crit">{synth.error.message}</Notice>}</div></Dialog>
      {drop && <DeleteDialog open onClose={() => setDrop(null)} path={`/microsoft/snapshots/${drop.id}`} what="snapshot" refresh={["/microsoft/snapshots"]} onDeleted={() => { // Drop the row first, so nothing asks the API for a snapshot that is gone.
        const id = drop.id; qc.setQueryData<{ items: SnapshotRow[] }>(["/microsoft/snapshots"], (d) => d && { items: d.items.filter((r) => r.id !== id) }); if (pick === id) setPick(null); setTimeout(() => qc.removeQueries({ queryKey: [`/microsoft/snapshots/${id}`] })); void qc.invalidateQueries({ queryKey: ["/microsoft/snapshots"], exact: true }); }}><p>“{shortLabel(drop)}” from {time(drop.created_at)} will be deleted. Findings already created from it stay.</p></DeleteDialog>}
    </Page>
  );
}
