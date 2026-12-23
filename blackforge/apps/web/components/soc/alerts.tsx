"use client";
import { ChevronDown, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Button, Demo, Empty, LinkButton, Load, Menu, Select, Status } from "@/components/ui";
import { useGet } from "@/lib/api";
import { ago, plural, utc, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { Capped, ENTITY, Filters, SEVERITIES, SearchBox, useUrl, type Alert, type List, type LogImport, type Rule } from "./shared";
import { EscalateDialog, TriageDialog, type Move } from "./triage";

const PAGE = 50;
const th = "whitespace-nowrap border-b border-line py-2 pr-4 text-left text-cap font-medium text-ink-3";
const Check = (p: React.ComponentProps<"input"> & { label: string; some?: boolean }) => { const { label, some, ...rest } = p; return <label className="relative z-[1] -m-2 grid size-8 cursor-pointer place-items-center pointer-coarse:size-11"><input type="checkbox" aria-label={label} ref={(el) => { if (el) el.indeterminate = !!some; }} className="size-4 cursor-pointer accent-[var(--bf-cyan)]" {...rest} /></label>; };

export function Alerts() {
  const url = useUrl(), can = useCan(), status = url.get("status", "new"), sev = url.get("severity"), q = url.get("q"), entity = url.get("entity"), rule = url.get("rule"), imp = url.get("import");
  const query = useGet<List<Alert>>(`/alerts?limit=500${status === "all" ? "" : `&status=${encodeURIComponent(status)}`}${q ? `&q=${encodeURIComponent(q)}` : ""}${imp ? `&import_id=${encodeURIComponent(imp)}` : ""}`, { refetchInterval: 60_000, placeholderData: (p) => p });
  const rules = useGet<{ items: Rule[] }>(rule ? "/rules" : null), imports = useGet<{ items: LogImport[] }>(imp ? "/log-imports" : null);
  const [picked, setPicked] = useState<Set<string>>(new Set()), [limit, setLimit] = useState(PAGE), [dialog, setDialog] = useState<{ kind: Move | "escalate"; alerts: Alert[] } | null>(null);
  // The API cannot filter alerts by severity, rule or entity, so those are applied to the rows it returned.
  const rows = useMemo(() => { const at = entity.indexOf(":"), kind = entity.slice(0, at), value = entity.slice(at + 1); return (query.data?.items ?? []).filter((a) => (!sev || a.severity === sev) && (!rule || a.rule_id === rule) && (!entity || a.entities?.[kind]?.includes(value))); }, [query.data, sev, rule, entity]);
  const shown = rows.slice(0, limit), chosen = rows.filter((a) => picked.has(a.id));
  const set = (p: Record<string, string | null>) => { url.set(p); setPicked(new Set()); setLimit(PAGE); };
  const filtered = !!(sev || q || entity || rule || imp || status !== "new"), clear = () => set({ status: null, severity: null, q: null, entity: null, rule: null, import: null });
  const act = (kind: Move | "escalate", alerts: Alert[]) => setDialog({ kind, alerts });
  const Chip = ({ k, label }: { k: string; label: string }) => <span className="inline-flex min-h-7 max-w-full items-center gap-1 rounded-sm bg-raised pl-2 text-cap text-ink-2"><span className="min-w-0 [overflow-wrap:anywhere]">{label}</span><button type="button" aria-label={`Remove filter ${label}`} onClick={() => set({ [k]: null })} className="grid size-7 shrink-0 place-items-center text-ink-3 hover:text-ink pointer-coarse:size-11"><X size={13} /></button></span>;
  return (
    <>
      <Filters>
        <SearchBox label="Search alerts" value={q} onChange={(v) => set({ q: v })} />
        <Select aria-label="Status" className="w-40 max-sm:flex-1" value={status} onChange={(e) => set({ status: e.target.value === "new" ? null : e.target.value })} options={["new", "triaged", "escalated", "dismissed", { value: "all", label: "All statuses" }]} />
        <Select aria-label="Severity" className="w-40 max-sm:flex-1" value={sev} blank="All severities" onChange={(e) => set({ severity: e.target.value })} options={SEVERITIES} />
        {entity && <Chip k="entity" label={`${ENTITY[entity.split(":")[0]] ?? words(entity.split(":")[0])}: ${entity.slice(entity.indexOf(":") + 1)}`} />}
        {rule && <Chip k="rule" label={rules.data?.items.find((r) => r.id === rule)?.title ?? rule} />}
        {imp && <Chip k="import" label={imports.data?.items.find((i) => i.id === imp)?.name ?? "One import"} />}
        {filtered && <Button kind="quiet" onClick={clear}>Clear filters</Button>}
      </Filters>
      {can && chosen.length > 0 && <div role="region" aria-label="Selected alerts" className="sticky top-14 z-20 mb-2 flex flex-wrap items-center gap-2 rounded-md border border-line-strong bg-raised px-3 py-2"><span aria-live="polite" className="mr-2 text-label font-medium">{chosen.length} selected</span><Button small onClick={() => act("triaged", chosen)}>Mark triaged</Button><Button small onClick={() => act("dismissed", chosen)}>Dismiss</Button><Button small onClick={() => act("escalate", chosen)}>Escalate to incident</Button><Button small kind="quiet" onClick={() => setPicked(new Set())}>Clear selection</Button></div>}
      <Load q={query} rows={8}>{(d) => !rows.length
        ? filtered ? <Empty title="No alerts match these filters" action={<Button onClick={clear}>Clear filters</Button>} /> : <Empty title="No alerts are waiting for triage" action={can && <LinkButton href="/soc?tab=logs&new=1">Import logs</LinkButton>}>Alerts appear when an imported log matches a detection rule. Nothing here is monitored live.</Empty>
        : <>
          <p className="mb-1 text-cap text-ink-3" aria-live="polite">{plural(rows.length, "alert")}. Each one is suspicious activity to check, not a confirmed compromise.</p>
          <table className="w-full border-collapse text-left">
            <caption className="sr-only">Alerts</caption>
            <thead><tr>{can && <th scope="col" className="w-9 border-b border-line py-2 align-middle"><Check label="Select every alert shown" checked={shown.every((a) => picked.has(a.id))} some={chosen.length > 0 && !shown.every((a) => picked.has(a.id))} onChange={(e) => setPicked(e.target.checked ? new Set(shown.map((a) => a.id)) : new Set())} /></th>}<th scope="col" className={th}>Alert</th><th scope="col" className={`${th} max-md:hidden`}>Severity</th><th scope="col" className={`${th} max-lg:hidden`}>Confidence</th><th scope="col" className={`${th} max-md:hidden`}>Last seen</th>{status !== "new" && <th scope="col" className={`${th} max-md:hidden`}>Status</th>}{can && <th scope="col" className={th}><span className="sr-only">Actions</span></th>}</tr></thead>
            <tbody>{shown.map((a) => (
              <tr key={a.id} className={`relative border-b border-line hover:bg-hover/50 ${picked.has(a.id) ? "bg-hover/40" : ""}`}>
                {can && <td className="w-9 py-3 align-top"><Check label={`Select ${a.title}`} checked={picked.has(a.id)} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(a.id); else n.delete(a.id); return n; })} /></td>}
                <td className="min-w-0 py-2.5 pr-4 align-top"><Link href={`/soc/alerts/${a.id}`} className="font-medium [overflow-wrap:anywhere] after:absolute after:inset-0">{a.title}</Link>{a.is_demo && <span className="ml-2"><Demo /></span>}<p className="mt-0.5 line-clamp-2 max-w-[90ch] text-label text-ink-3 [overflow-wrap:anywhere]">{a.summary}</p><p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-cap text-ink-3 md:hidden"><Status value={a.severity} />{status !== "new" && <Status value={a.status} />}<span className="leading-[18px]">{a.last_seen ? ago(a.last_seen) : "No time recorded"}</span></p></td>
                <td className="py-2.5 pr-4 align-top max-md:hidden"><Status value={a.severity} /></td>
                <td className="py-2.5 pr-4 align-top text-label text-ink-2 max-lg:hidden">{words(a.confidence)}</td>
                <td className="whitespace-nowrap py-2.5 pr-4 align-top text-label text-ink-2 max-md:hidden" title={utc(a.last_seen)}>{a.last_seen ? ago(a.last_seen) : "Not recorded"}</td>
                {status !== "new" && <td className="py-2.5 pr-4 align-top max-md:hidden"><Status value={a.status} /></td>}
                {can && <td className="w-px py-2 align-top"><span className="relative z-[1]"><Menu trigger={<Button small aria-label={`Triage ${a.title}`}>Triage<ChevronDown size={14} aria-hidden /></Button>} items={[a.status !== "triaged" && { label: "Mark triaged", onSelect: () => act("triaged", [a]) }, a.status !== "dismissed" && { label: "Dismiss", onSelect: () => act("dismissed", [a]) }, !a.incident_id && { label: "Escalate to incident", onSelect: () => act("escalate", [a]) }, a.status !== "new" && !a.incident_id && { label: "Reopen", onSelect: () => act("new", [a]) }]} /></span></td>}
              </tr>))}</tbody>
          </table>
          {rows.length > limit && <div className="py-4"><Button onClick={() => setLimit((l) => l + PAGE)}>Show {Math.min(PAGE, rows.length - limit)} more</Button></div>}
          <Capped shown={d.items.length} total={d.total} what="alerts" />
        </>}</Load>
      {dialog && (dialog.kind === "escalate" ? <EscalateDialog alerts={dialog.alerts} onClose={() => setDialog(null)} onDone={() => setPicked(new Set())} /> : <TriageDialog alerts={dialog.alerts} to={dialog.kind} onClose={() => setDialog(null)} onDone={() => setPicked(new Set())} />)}
    </>
  );
}
