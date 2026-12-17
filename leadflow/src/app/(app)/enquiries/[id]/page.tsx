import Link from "next/link";
import { notFound } from "next/navigation";
import { aiSuggest, reclassify, reopenEnquiry, resolveEnquiry } from "@/app/actions";
import { enrichAction, eraseEnquiryAction } from "@/app/platform-actions";
import { aiConfigured } from "@/ai/assist";
import { getSettings } from "@/lib/store";
import { getDb } from "@/db/client";
import { ActionCard } from "@/components/actions";
import { flagLabel } from "@/components/enquiries";
import { Badge, Card, Notice, PageHeader, StatusBadge, fmt, sourceLabel } from "@/components/ui";
import { CATEGORIES, type Category, type CrmLead, type CrmTask } from "@/domain/types";
import { normEmail, normPhone, nameSimilarity } from "@/lib/normalise";
import { enquiryDetail } from "@/lib/queries";
import { can, requireUser } from "@/lib/session";
import { buildJourney, type JourneyKind } from "@/engine/journey";
import { SLA_STATES } from "@/engine/sla";
import { scopeFor } from "@/lib/scope";
import { fmtLocal } from "@/lib/time";

export const metadata = { title: "Enquiry" };

const DOMAIN_TYPE: Record<string, string> = { free_mail: "a free personal mail provider", disposable: "a disposable address service", business: "looks like an organisation’s own domain", none: "no domain" };

export default async function EnquiryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string }> }) {
  const user = await requireUser("view");
  const { id } = await params, { notice } = await searchParams;
  const d = /^[0-9a-f-]{36}$/.test(id) ? await enquiryDetail(await getDb(), id, await scopeFor(await getDb(), user)) : null;
  if (!d) notFound();
  const { e } = d, review = can(user, "review");
  const aiOn = review && aiConfigured() && (await getSettings(await getDb())).ai.enabled;
  const lead = d.crm.find((r) => r.entity === "lead" && r.id === e.dynamicsLeadId)?.data as unknown as CrmLead | undefined;
  const others = d.crm.filter((r) => r.entity !== "task" && r.id !== e.dynamicsLeadId);
  const tasks = d.crm.filter((r) => r.entity === "task").map((r) => r.data as unknown as CrmTask);
  const tz = (await getSettings(await getDb())).scheduling.timezone;
  const journey = buildJourney({ enquiry: e, events: d.events.map(({ ev, sourceName }) => ({ id: ev.id, occurredAt: ev.occurredAt, role: ev.role, ingestionChannel: ev.ingestionChannel, sourceName: sourceName ?? "Unknown source" })), lead, tasks, ownerName: lead?.ownerId ? d.owners.get(lead.ownerId) : undefined, actions: d.actions, sla: e.sla });
  const KIND: Record<JourneyKind, [string, string]> = { observed: ["Observed", "ok"], inferred: ["Inferred", "warn"], expected: ["Expected", "info"], missing: ["Overdue", "bad"] };
  const eq = (a?: string | null, b?: string | null, kind?: "email" | "phone" | "name") =>
    !a || !b ? null : kind === "email" ? normEmail(a) === normEmail(b) : kind === "phone" ? normPhone(a) === normPhone(b) : nameSimilarity(a, b) >= 0.8;
  const compare: [string, string | null | undefined, string | null | undefined, boolean | null][] = [
    ["Contact name", e.contactName, lead?.fullName, eq(e.contactName, lead?.fullName)],
    ["Email address", e.email, lead?.email, eq(e.email, lead?.email, "email")],
    ["Telephone", e.phone, lead?.phone ?? lead?.mobile, eq(e.phone, lead?.phone ?? lead?.mobile, "phone")],
    ["Company", e.company, lead?.company, eq(e.company, lead?.company)],
    ["Enquiry / topic", e.description, lead ? [lead.subject, lead.description].filter(Boolean).join(" — ") : undefined, null],
    ["Received / created", fmt(e.submittedAt), lead ? fmt(lead.createdOn) : undefined, null],
    ["Owner", "—", lead ? d.owners.get(lead.ownerId ?? "") ?? lead.ownerId ?? "none" : undefined, null],
  ];
  return (
    <>
      <PageHeader title={`ENQ-${e.ref} · ${e.contactName ?? e.email ?? "Unknown contact"}`} description={`${sourceLabel(e.originalSource)}${e.website ? ` · ${e.website}` : ""}${e.formName ? ` · ${e.formName}` : ""} · received ${fmt(e.submittedAt)} UK time`}>
        <Link className="btn" href="/enquiries">Back to list</Link>
      </PageHeader>
      <Notice text={notice} />
      <div className="card mb-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={e.status} /><Badge>{CATEGORIES[e.category as Category] ?? e.category}</Badge>
          {e.department && <Badge>{e.department}</Badge>}{e.resolvedAt && <Badge tone="ok">Resolved: {e.resolution?.replaceAll("_", " ")} by {e.resolvedBy}</Badge>}
          {e.flags.map((f) => <Badge key={f} tone="warn">{flagLabel(f)}</Badge>)}
        </div>
        <p className="mt-3 text-sm text-slate-800">{e.explanation}</p>
        {e.recommendation && e.recommendation.action !== "none" && <p className="mt-2 text-sm"><span className="font-medium">Recommended action:</span> {e.recommendation.summary}</p>}
        <p className="mt-2 text-xs text-slate-500">Last reconciled {fmt(e.lastReconciledAt)} UK time · match confidence {e.matchConfidence != null ? `${Math.round(e.matchConfidence * 100)}%` : "n/a"}</p>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title="Source submission compared with Dynamics 365">
            <table className="w-full border-collapse text-sm">
              <thead><tr><th className="th w-40">Field</th><th className="th">Original source</th><th className="th">Dynamics lead {lead ? "" : "(none matched)"}</th><th className="th w-24">Match</th></tr></thead>
              <tbody>{compare.map(([label, a, b, ok]) => (
                <tr key={label}><td className="td text-slate-600">{label}</td><td className="td break-words whitespace-pre-wrap">{a || "—"}</td><td className="td break-words whitespace-pre-wrap">{b ?? "—"}</td>
                  <td className="td">{ok == null ? "" : ok ? <Badge tone="ok">Same</Badge> : <Badge tone="bad">Differs</Badge>}</td></tr>
              ))}</tbody>
            </table>
            {(e.campaign || e.consent) && <dl className="mt-3 grid grid-cols-[10rem_1fr] gap-y-1 text-xs">
              {e.campaign && <><dt className="text-slate-500">Marketing campaign</dt><dd>{Object.entries(e.campaign).map(([k, v]) => `${k}=${v}`).join(" · ")}</dd></>}
              {e.consent && <><dt className="text-slate-500">Consent recorded</dt><dd>{Object.entries(e.consent).map(([k, v]) => `${k}: ${String(v)}`).join(" · ")}</dd></>}
            </dl>}
            {e.inferred.length > 0 && <p className="mt-3 text-xs text-amber-800">Inferred rather than supplied by the source: {e.inferred.join(", ")}.</p>}
          </Card>

          <Card title="Journey">
            <p className="mb-3 text-xs text-slate-500">Observed steps carry a time recorded by a system. Inferred steps are deduced by LeadFlow and say how. Expected steps are targets from the SLA policy or a task due date. Times are UK time.</p>
            <ol className="space-y-2">{journey.map((j) => (
              <li key={j.key} className={`border-l-2 pl-3 text-sm ${j.kind === "missing" ? "border-red-400" : j.kind === "observed" ? "border-emerald-400" : "border-slate-300 border-dashed"}`}>
                <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{j.label}</span><Badge tone={KIND[j.kind][1]}>{KIND[j.kind][0]}</Badge><span className="text-xs text-slate-500">{j.at ? fmtLocal(j.at, tz) : "no time recorded"} · {j.source}</span></div>
                <div className="text-xs text-slate-600">{j.detail}</div>
              </li>))}</ol>
          </Card>

          <Card title="Evidence">
            {e.evidence.length ? <ul className="space-y-2 text-sm">{e.evidence.map((x, i) => (<li key={i}><span className="font-medium">{x.label}:</span> {x.detail}{x.ref && <span className="ml-1 font-mono text-xs text-slate-400">{x.ref}</span>}</li>))}</ul> : <p className="text-sm text-slate-500">No supporting records were found.</p>}
          </Card>

          <Card title={`Related source events (${d.events.length})`}>
            <ul className="space-y-3">{d.events.map(({ ev, sourceName }) => (
              <li key={ev.id} className="rounded-md border border-slate-200 p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium">{sourceName ?? "Unknown source"} <span className="font-normal text-slate-500">· {ev.ingestionChannel} · {fmt(ev.occurredAt)} UK time</span></div>
                  <div className="flex gap-1.5"><Badge tone={ev.role === "primary" ? "info" : "muted"}>{ev.role === "primary" ? "Original submission" : "Duplicate notification"}</Badge>
                    {ev.data.extraction && <Badge>{ev.data.extraction.method} {Math.round(ev.data.extraction.confidence * 100)}%</Badge>}</div>
                </div>
                <div className="mt-1 text-xs text-slate-500">Source record id <span className="font-mono">{ev.sourceRecordId}</span>
                  {ev.link && /^https:\/\//.test(ev.link) && <> · <a className="link" href={ev.link} target="_blank" rel="noopener noreferrer">open original</a></>}
                  {ev.correlation && <> · grouped at {Math.round(ev.correlation.confidence * 100)}%: {ev.correlation.reasons.join("; ")}</>}</div>
                {ev.data.description && <p className="mt-2 break-words whitespace-pre-wrap text-slate-700">{ev.data.description}</p>}
                {ev.data.categoryReasons && <p className="mt-1 text-xs text-slate-500">Classification: {ev.data.categoryReasons.join("; ")}</p>}
                {ev.data.meta && <p className="mt-1 text-xs text-slate-500">{Object.entries(ev.data.meta).filter(([, v]) => v != null && typeof v !== "object").map(([k, v]) => `${k}: ${v}`).join(" · ")}</p>}
              </li>
            ))}</ul>
          </Card>

          <Card title="Matching Dynamics records and tasks">
            {!lead && !others.length && !tasks.length && <p className="text-sm text-slate-500">None.</p>}
            <ul className="space-y-1.5 text-sm">
              {lead && <li><Badge tone="ok">Lead</Badge> {lead.fullName} · {lead.email} · {lead.state} · created {fmt(lead.createdOn)} <span className="font-mono text-xs text-slate-400">{lead.id}</span></li>}
              {others.map((r) => { const x = r.data as { fullName?: string; name?: string; email?: string }; return <li key={r.id}><Badge>{r.entity}</Badge> {x.fullName ?? x.name} {x.email && `· ${x.email}`} <span className="font-mono text-xs text-slate-400">{r.id}</span></li>; })}
              {tasks.map((t) => <li key={t.id}><Badge tone={t.state === "open" ? "info" : "muted"}>Task · {t.state}</Badge> {t.subject} · owner {d.owners.get(t.ownerId ?? "") ?? "none"} · due {fmt(t.scheduledEnd)}</li>)}
            </ul>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Recommended actions">
            <div className="space-y-3">{d.actions.map((a) => <ActionCard key={a.id} a={a} canReview={review} returnTo={`/enquiries/${e.id}`} />)}</div>
            {!d.actions.length && <p className="text-sm text-slate-500">No automation rule has proposed anything for this enquiry.</p>}
          </Card>
          <Card title="Service level">
            {e.sla ? <>
              <div className="flex flex-wrap items-center gap-2 text-sm"><Badge tone={SLA_STATES[e.sla.state].tone}>{SLA_STATES[e.sla.state].label}</Badge><span className="text-slate-600">Policy “{e.sla.policyName}” · {e.sla.businessHours ? "working hours" : "elapsed time"}</span></div>
              {e.sla.note && <p className="mt-2 text-sm text-slate-700">{e.sla.note}</p>}
              <ul className="mt-2 space-y-1.5 text-sm">{e.sla.milestones.map((m) => <li key={m.key}><span className="font-medium">{m.label}</span> <Badge tone={SLA_STATES[m.state].tone}>{SLA_STATES[m.state].label}</Badge><div className="text-xs text-slate-600">Due {fmtLocal(m.dueAt, tz)}{m.achievedAt ? ` · done ${fmtLocal(m.achievedAt, tz)}` : ""} · {m.note}</div></li>)}</ul>
              <p className="mt-2 text-xs text-slate-500">Evaluated {fmtLocal(e.sla.evaluatedAt, tz)} UK time.</p>
            </> : <p className="text-sm text-slate-500">Not evaluated yet. SLA clocks are evaluated every 15 minutes.</p>}
          </Card>
          <Card title="Validation results">
            <ul className="space-y-2 text-sm">{e.validation.map((v, n) => (
              <li key={`${v.ruleId ?? v.field}-${n}`} className="flex items-start gap-2">
                <Badge tone={v.ok ? "ok" : v.severity === "error" ? "bad" : v.severity === "info" ? "info" : "warn"}>{v.ok ? (v.resolvedAt ? "Resolved" : "OK") : v.severity === "error" ? "Error" : v.severity === "info" ? "Note" : "Check"}</Badge>
                <div className="min-w-0"><span className="font-medium">{v.field}</span>: {v.message}
                  {v.ruleId && <div className="text-xs text-slate-500">Rule <span className="font-mono">{v.ruleId}</span>{v.evidence ? ` · ${v.evidence}` : ""}{v.detectedAt ? ` · found ${fmt(v.detectedAt)}` : ""}{v.resolvedAt ? ` · resolved ${fmt(v.resolvedAt)}` : ""}</div>}
                  {!v.ok && v.action && <div className="text-xs text-slate-700">Recommended: {v.action}</div>}</div>
              </li>))}</ul>
          </Card>
          <Card title="Enrichment">
            {e.enrichment ? <div className="space-y-1.5 text-sm">
              <div className="flex flex-wrap items-center gap-2"><Badge tone="warn">Unverified hints</Badge><span className="text-xs text-slate-500">checked {fmt(e.enrichment.at)}</span></div>
              {e.enrichment.domain && <div>Email domain <span className="font-mono">{e.enrichment.domain}</span>: {DOMAIN_TYPE[e.enrichment.domainType ?? "none"]}</div>}
              {e.enrichment.mx?.checked && <div>Mail servers: {e.enrichment.mx.error ? `could not be checked (${e.enrichment.mx.error})` : e.enrichment.mx.found ? "the domain accepts email. This does not show that this mailbox exists." : "none published — email to this domain is likely to fail."}</div>}
              {e.enrichment.website?.checked && <div>Website: {e.enrichment.website.error ? `not checked (${e.enrichment.website.error})` : e.enrichment.website.reachable ? `responded${e.enrichment.website.title ? ` — “${e.enrichment.website.title}”` : ""}` : `did not respond normally (status ${e.enrichment.website.status ?? "unknown"})`}</div>}
              {e.enrichment.suggestions.map((sg, n) => <div key={n}>Suggested {sg.field}: <b>{sg.value}</b> <span className="text-xs text-slate-500">({sg.basis})</span></div>)}
              {e.enrichment.notes.map((nt) => <div key={nt} className="text-xs text-slate-600">{nt}</div>)}
            </div> : <p className="text-sm text-slate-500">Not checked yet.</p>}
            {review && <form action={enrichAction} className="mt-3"><input type="hidden" name="id" value={e.id} /><button className="btn btn-sm">{e.enrichment ? "Check again" : "Check domain"}</button></form>}
            <p className="mt-2 text-xs text-slate-500">Suggestions are never applied automatically and never overwrite Dynamics. A person decides whether to use them.</p>
          </Card>
          {review && (
            <Card title="Resolve or reclassify">
              {e.resolvedAt ? (
                <form action={reopenEnquiry}><input type="hidden" name="id" value={e.id} /><button className="btn">Reopen</button></form>
              ) : (
                <form action={resolveEnquiry} className="space-y-2">
                  <input type="hidden" name="id" value={e.id} />
                  <select name="resolution" className="input" aria-label="Resolution"><option value="resolved_in_dynamics">Fixed in Dynamics</option><option value="accepted_as_is">Accepted as it is</option><option value="not_actionable">Not actionable</option><option value="duplicate">Duplicate</option></select>
                  <textarea name="note" className="input" rows={2} maxLength={1000} placeholder="Why (recorded in the audit log)" required />
                  <button className="btn btn-primary">Mark resolved</button>
                </form>
              )}
              <form action={reclassify} className="mt-4 flex items-end gap-2 border-t border-slate-200 pt-3">
                <input type="hidden" name="id" value={e.id} />
                <label className="flex-1"><span className="label">Category</span><select name="category" className="input" defaultValue={e.category}>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                <button className="btn">Reclassify</button>
              </form>
              {aiOn && <form action={aiSuggest} className="mt-3"><input type="hidden" name="id" value={e.id} /><button className="btn btn-sm">Ask AI for a suggestion</button><p className="mt-1 text-xs text-slate-500">Sends this enquiry&apos;s text to the organisation&apos;s Azure OpenAI resource. The answer is advisory and changes nothing.</p></form>}
            </Card>
          )}
          <Card title="Processing history">
            <ol className="space-y-2 text-xs">{d.history.map((h) => (
              <li key={h.seq} className="border-l-2 border-slate-200 pl-2"><div className="font-medium text-slate-800">{h.action}</div><div className="text-slate-500">{fmt(h.at)} · {h.actor}</div>
                <div className="break-words text-slate-600">{Object.entries(h.detail).filter(([k]) => ["from", "to", "explanation", "message", "note", "resolution"].includes(k)).map(([k, v]) => `${k}: ${v}`).join(" · ")}</div></li>
            ))}{!d.history.length && <li className="text-slate-500">No history yet.</li>}</ol>
          </Card>
          {can(user, "admin") && (
            <Card title="Erase this enquiry">
              <p className="text-sm text-slate-600">For a data-protection erasure request. Removes this enquiry, its proposals, workflow runs and alerts from LeadFlow and reduces its source events to identifiers so it is not imported again. It cannot be undone. Dynamics 365, the mailbox and the original source are not touched.</p>
              <form action={eraseEnquiryAction} className="mt-2 space-y-2"><input type="hidden" name="id" value={e.id} />
                <label className="block"><span className="label">Reason (kept in the audit log; do not include personal details)</span><input className="input w-full" name="reason" required minLength={5} maxLength={200} /></label>
                <label className="block"><span className="label">Type ERASE ENQ-{e.ref} to confirm</span><input className="input w-full" name="confirm" required autoComplete="off" /></label>
                <button className="btn btn-danger">Erase permanently</button></form>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
