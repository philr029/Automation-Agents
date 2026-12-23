"use client";
import { Notes } from "@/components/notes";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { Button, Demo, Dialog, Facts, LinkButton, Load, Notice, Page, Region, Skeleton, Status } from "@/components/ui";
import { useGet } from "@/lib/api";
import { ago, cx, plural, time, utc, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { ENTITY, EventDialog, Techniques, link, type Alert, type Incident, type List, type LogEvent, type LogImport, type Rule } from "./shared";
import { EscalateDialog, TriageDialog, type Move } from "./triage";

type Ev = Alert["evidence"][number];
const Bullets = ({ items }: { items: string[] }) => <ul className="list-disc space-y-1.5 pl-5 text-ink-2 marker:text-ink-3">{items.map((t) => <li key={t} className="max-w-[72ch]">{t}</li>)}</ul>;

/** Alerts keep an excerpt. The full event is looked up in the import when someone asks for it. */
function Source({ alert, ev, onClose }: { alert: Alert; ev: Ev; onClose: () => void }) {
  const q = useGet<List<LogEvent>>(`/log-events?import_id=${alert.import_id}&limit=500&q=${encodeURIComponent(ev.excerpt.slice(0, 200))}`), hit = q.data?.items.find((e) => e.idx === ev.index);
  if (hit) return <EventDialog event={hit} onClose={onClose} />;
  return <Dialog open onClose={onClose} title="Evidence event" description={ev.ts ? utc(ev.ts) : "No timestamp recorded"} footer={<LinkButton href={`/soc?tab=logs&import=${alert.import_id}`}>Open the import</LinkButton>}><p className="data whitespace-pre-wrap [overflow-wrap:anywhere]">{ev.excerpt}</p>{q.isPending ? <Skeleton rows={3} /> : <Notice tone={q.error ? "crit" : "none"}>{q.error ? q.error.message : `The full event could not be matched to this excerpt. It is record ${ev.line} of the imported file.`}</Notice>}</Dialog>;
}

export function AlertDetail({ id }: { id: string }) {
  const q = useGet<Alert>(`/alerts/${id}`), a = q.data;
  return a ? <Body a={a} /> : <Page title="Alert" back={{ href: "/soc", label: "Alerts" }}><Load q={q} rows={8}>{() => null}</Load></Page>;
}
function Body({ a }: { a: Alert }) {
  const can = useCan(), [dialog, setDialog] = useState<Move | "escalate" | null>(null), [ev, setEv] = useState<Ev | null>(null);
  const rules = useGet<{ items: Rule[] }>("/rules", { staleTime: 3_600_000 }), rule = rules.data?.items.find((r) => r.id === a.rule_id);
  const incident = useGet<Incident>(a.incident_id ? `/incidents/${a.incident_id}` : null), imp = useGet<LogImport>(a.import_id ? `/log-imports/${a.import_id}` : null), others = useGet<List<Alert>>("/alerts?limit=500");
  const related = useMemo(() => (others.data?.items ?? []).filter((o) => o.id !== a.id).map((o) => ({ o, shared: Object.entries(a.entities).filter(([k]) => k !== "countries").flatMap(([k, v]) => v.filter((x) => o.entities?.[k]?.includes(x))) })).filter((x) => x.shared.length).sort((x, y) => y.shared.length - x.shared.length), [others.data, a]);
  const Side = ({ title, children }: { title: string; children: ReactNode }) => <Region title={title}>{children}</Region>;
  return (
    <Page back={{ href: "/soc", label: "Alerts" }} title={a.title} sub={<span className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1"><Status value={a.severity}>{words(a.severity)} severity</Status><Status tone="none">{words(a.confidence)} confidence</Status><Status value={a.status} />{a.is_demo && <Demo />}</span>}
      actions={can && <>{a.status === "new" || a.incident_id ? null : <Button onClick={() => setDialog("new")}>Reopen</Button>}{a.status !== "dismissed" && !a.incident_id && <Button onClick={() => setDialog("dismissed")}>Dismiss</Button>}{a.status !== "triaged" && !a.incident_id && <Button onClick={() => setDialog("triaged")}>Mark triaged</Button>}{a.incident_id ? <LinkButton kind="primary" href={`/soc/incidents/${a.incident_id}`}>Open incident{incident.data && ` ${incident.data.reference}`}</LinkButton> : <Button kind="primary" onClick={() => setDialog("escalate")}>Escalate to incident</Button>}</>}>
      <div className="grid gap-x-10 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <Region title="Why it fired" note="Suspicious activity to check. This is not evidence of a confirmed compromise.">
            <p className="max-w-[72ch] text-[15px] leading-[23px] [overflow-wrap:anywhere]">{a.summary}</p>
            {rule && <p className="mt-3 max-w-[72ch] text-ink-2">{rule.description} {rule.rationale}</p>}
          </Region>
          <Region title={`Confidence: ${a.confidence}`} note="How directly the log shows the behaviour described, not how likely an attack is."><p className="max-w-[72ch] text-ink-2 [overflow-wrap:anywhere]">{a.confidence_reason}</p></Region>
          <Region title="Evidence" note={a.evidence.length >= 25 ? "The alert keeps up to 25 events: the earliest and the latest. The import may hold more." : `${plural(a.evidence.length, "event")} from the imported log. Times are UTC.`} actions={a.import_id && <LinkButton small kind="quiet" href={`/soc?tab=logs&import=${a.import_id}`}>Open the import</LinkButton>}>
            <ol className="border-t border-line">{[...a.evidence].sort((x, y) => (x.ts ?? "~").localeCompare(y.ts ?? "~") || x.index - y.index).map((e) => <li key={`${e.index}-${e.line}`} className="border-b border-line"><button type="button" disabled={!a.import_id} onClick={() => setEv(e)} className="grid w-full gap-x-5 gap-y-0.5 py-2 text-left enabled:hover:bg-hover/50 sm:grid-cols-[170px_minmax(0,1fr)]"><span className="data text-ink-3">{e.ts ? utc(e.ts) : "No timestamp"}</span><span className="data [overflow-wrap:anywhere]">{e.excerpt}</span></button></li>)}</ol>
          </Region>
          {rules.isPending ? <Skeleton rows={4} /> : rules.error ? <Notice tone="warn">The rule’s guidance didn’t load. {rules.error.message}</Notice> : !rule ? <Notice tone="none">Rule {a.rule_id} is no longer in this version, so its guidance isn’t available.</Notice> : <>
            <Region title="What else could explain this" note="Rule these out before drawing a conclusion."><Bullets items={rule.false_positives} /></Region>
            <Region title="What to check next"><Bullets items={rule.recommended_steps} /></Region>
          </>}
        </div>
        <aside className="min-w-0" aria-label="Alert details">
          <Side title="Details"><Facts className="grid-cols-1" rows={[["First seen", <span key="f" title={utc(a.first_seen)}>{time(a.first_seen, true)}</span>], ["Last seen", <span key="l" title={utc(a.last_seen)}>{time(a.last_seen, true)}</span>], ["Import", a.import_id ? <Link key="i" className={link} href={`/soc?tab=logs&import=${a.import_id}`}>{imp.data?.name ?? "Open"}</Link> : null], ["Rule", <Link key="r" className={cx("data", link)} href={`/soc?tab=rules&rule=${encodeURIComponent(a.rule_id)}`}>{a.rule_id}</Link>], ["ATT&CK", <Techniques key="t" ids={a.mitre} />], ["Triaged", a.triaged_at ? ago(a.triaged_at) : "Not yet"]]} /></Side>
          {a.triage_note && <Side title="Triage note"><p className="whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]">{a.triage_note}</p></Side>}
          <Side title="Involved">{Object.entries(a.entities).length ? <dl className="space-y-3">{Object.entries(a.entities).map(([k, v]) => <div key={k}><dt className="text-cap text-ink-3">{ENTITY[k] ?? words(k)}</dt>{v.slice(0, 12).map((x) => <dd key={x}><Link href={`/soc?status=all&entity=${encodeURIComponent(`${k}:${x}`)}`} title="Show every alert that names this" className="data inline-flex min-h-6 items-center hover:text-cyan [overflow-wrap:anywhere] pointer-coarse:min-h-11">{x}</Link></dd>)}{v.length > 12 && <dd className="text-cap text-ink-3">and {v.length - 12} more</dd>}</div>)}</dl> : <p className="text-label text-ink-3">The log did not name an account, address or host.</p>}</Side>
          <Side title="Related alerts">{others.isPending ? <Skeleton rows={2} /> : related.length ? <ul>{related.slice(0, 6).map(({ o, shared }) => <li key={o.id} className="relative border-b border-line py-2 last:border-0 hover:bg-hover/50"><Link href={`/soc/alerts/${o.id}`} className="text-label font-medium after:absolute after:inset-0">{o.title}</Link><p className="truncate text-cap text-ink-3">{words(o.severity)} · {words(o.status)} · shares {shared.slice(0, 2).join(", ")}</p></li>)}</ul> : <p className="text-label text-ink-3">No other alert names the same account, address or host.</p>}</Side>
          <Notes type="alert" id={a.id} />
        </aside>
      </div>
      {ev && <Source alert={a} ev={ev} onClose={() => setEv(null)} />}
      {dialog && (dialog === "escalate" ? <EscalateDialog alerts={[a]} onClose={() => setDialog(null)} /> : <TriageDialog alerts={[a]} to={dialog} onClose={() => setDialog(null)} />)}
    </Page>
  );
}
