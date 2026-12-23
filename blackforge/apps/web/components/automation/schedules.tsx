"use client";
import { History, MoreHorizontal, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { ApiError, api, useGet, useRefresh, useSend } from "@/lib/api";
import { ago, cx, time, words } from "@/lib/format";
import { useCan, useMe } from "@/lib/me";
import { useNew } from "@/lib/params";
import { DeleteDialog } from "../record-form";
import { Button, Dialog, Empty, Field, IconButton, Input, Load, Menu, Notice, Select, Status, Table, Toggle, useToast } from "../ui";
import { BLANK, DAYS, cronProblem, describe, ordinal, toCron, toPlan, upcoming, validZone, type Plan } from "./cron";
import { Switch, going, jobName, jobState, outcome, took, useCatalogue, type Job } from "./shared";

interface Schedule { id: string; name: string; kind: string; cron: string; timezone: string; payload: Record<string, string>; enabled: boolean; next_run_at: string | null; last_run_at: string | null; last_job_id: string | null; last_status: string | null; last_error: string | null }
const PATHS = ["/schedules", "/jobs"];
const body = (s: Schedule) => ({ name: s.name, kind: s.kind, cron: s.cron, timezone: s.timezone, payload: s.payload, enabled: s.enabled });
const when = (d: Date | string, tz: string) => new Date(d).toLocaleString("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function Schedules() {
  const q = useGet<{ items: Schedule[] }>("/schedules", { refetchInterval: (x) => (x.state.data?.items.some((s) => going(s.last_status)) ? 2500 : 30_000) }), cat = useCatalogue(), can = useCan("automation.manage"), toast = useToast();
  const [create, setCreate] = useNew(), [edit, setEdit] = useState<Schedule | null>(null), [drop, setDrop] = useState<Schedule | null>(null), [past, setPast] = useState<Schedule | null>(null), fail = (e: Error) => toast(e.message, "crit");
  const toggle = useSend<Schedule, Schedule>("PUT", (s) => `/schedules/${s.id}`, { refresh: PATHS, body, onSuccess: (s) => toast(`${s.name} is ${s.enabled ? "on" : "off"}`) });
  const run = useSend<any, Schedule>("POST", (s) => `/schedules/${s.id}/run`, { refresh: PATHS, body: () => ({}), onSuccess: (_, s) => toast(`${s.name} added to the queue`, "cyan") });
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3"><p className="max-w-[68ch] text-ink-2">Each schedule runs one built-in job. Times follow the schedule’s own time zone, including when the clocks change.</p>{can && <Button kind="primary" icon={Plus} onClick={() => setCreate(true)}>New schedule</Button>}</div>
      <Load q={q}>{(d) => <Table label="Schedules" rows={d.items} cols={[
        { key: "name", label: "Schedule", render: (s) => <>{s.name}<span className="block text-cap font-normal text-ink-3">{jobName(cat.data, s.kind)}{s.payload.template && `: ${words(s.payload.template)}, ${words(s.payload.format ?? "pdf")}`}</span><span className="mt-0.5 block text-cap font-normal text-ink-2 md:hidden">{describe(s.cron)}</span></> },
        { key: "cron", label: "Runs", hide: "md", render: (s) => <><span className="text-label">{describe(s.cron)}</span><span className="block text-cap text-ink-3">{s.timezone.replace(/_/g, " ")}</span></> },
        { key: "next_run_at", label: "Next run", hide: "sm", className: "whitespace-nowrap", render: (s) => s.enabled && s.next_run_at ? <><span className="text-label">{when(s.next_run_at, s.timezone)}</span><span className="block text-cap text-ink-3">{ago(s.next_run_at)}</span></> : <span className="text-label text-ink-3">Not scheduled</span> },
        { key: "last", label: "Last run", render: (s) => s.last_run_at ? <><Status value={s.last_status}>{s.last_status ? jobState({ status: s.last_status, error: s.last_error }) : "Unknown"}</Status><span className="block text-cap text-ink-3">{ago(s.last_run_at)}</span>{s.last_error && <span className="block max-w-56 text-cap text-crit [overflow-wrap:anywhere]">{s.last_error}</span>}</> : <span className="text-label text-ink-3 sm:whitespace-nowrap">Never run</span> },
        { key: "enabled", label: "On", render: (s) => can ? <Switch label={`${s.name} enabled`} checked={toggle.isPending && toggle.variables.id === s.id ? toggle.variables.enabled : s.enabled} disabled={toggle.isPending} onChange={(enabled) => toggle.mutate({ ...s, enabled }, { onError: fail })} /> : s.enabled ? "On" : "Off" },
        { key: "menu", label: "Actions", num: true, render: (s) => <span className="inline-flex items-center">{can && <span className="max-sm:hidden"><Button small kind="quiet" className="whitespace-nowrap" icon={Play} aria-label={`Run now: ${s.name}`} disabled={going(s.last_status)} busy={run.isPending && run.variables.id === s.id} onClick={() => run.mutate(s, { onError: fail })}>Run now</Button></span>}<Menu trigger={<IconButton icon={MoreHorizontal} label={`Actions for ${s.name}`} />} items={[can && { label: "Run now", icon: Play, disabled: going(s.last_status), onSelect: () => run.mutate(s, { onError: fail }) }, { label: "Run history", icon: History, onSelect: () => setPast(s) }, can && { label: "Edit schedule", icon: Pencil, onSelect: () => setEdit(s) }, can && { label: "Delete schedule", icon: Trash2, danger: true, onSelect: () => setDrop(s) }]} /></span> },
      ]} empty={<Empty title="No schedules">Add one to run a built-in job, such as a daily summary, at a time you choose.</Empty>} />}</Load>
      {((create && can) || edit) && <Editor key={edit?.id ?? "new"} s={edit} onClose={() => { setEdit(null); if (create) setCreate(false); }} />}
      {drop && <DeleteDialog open onClose={() => setDrop(null)} path={`/schedules/${drop.id}`} what="schedule" refresh={PATHS}><p>“{drop.name}” will stop running. Jobs it already started, and anything they produced, stay.</p></DeleteDialog>}
      {past && <Past s={past} onClose={() => setPast(null)} />}
    </>
  );
}
function Past({ s, onClose }: { s: Schedule; onClose: () => void }) {
  const q = useGet<{ items: Job[] }>("/jobs"), cat = useCatalogue();
  return <Dialog open wide onClose={onClose} title={`Run history: ${s.name}`} description={`Recent runs of “${jobName(cat.data, s.kind)}”. Jobs do not record which schedule started them, so runs started another way are included. This covers the workspace’s last 100 jobs.`}>
    <Load q={q}>{(d) => <Table label="Run history" rows={d.items.filter((j) => j.kind === s.kind)} cols={[
      { key: "created_at", label: "Requested", render: (j) => <>{time(j.created_at)}{j.id === s.last_job_id && <span className="block text-cap font-normal text-ink-3">This schedule’s latest run</span>}</> }, { key: "status", label: "Status", render: (j) => <Status value={j.status}>{jobState(j)}</Status> },
      { key: "took", label: "Took", hide: "sm", render: took }, { key: "result", label: "Result", render: (j) => <span className={cx("text-label [overflow-wrap:anywhere]", j.error ? "text-crit" : "text-ink-2")}>{j.error ?? (outcome(j.result) || "–")}</span> },
    ]} empty={<Empty title="No recent runs">Use “Run now” to try it straight away.</Empty>} />}</Load></Dialog>;
}
const EVERY = [{ value: "daily", label: "Every day" }, { value: "weekly", label: "On chosen weekdays" }, { value: "monthly", label: "Every month" }, { value: "hours", label: "Every few hours" }, { value: "hourly", label: "Every hour" }, { value: "minutes", label: "Every few minutes" }, { value: "custom", label: "Custom expression" }];
function Editor({ s, onClose }: { s: Schedule | null; onClose: () => void }) {
  const me = useMe(), cat = useCatalogue(), reports = useGet<{ items: { key: string; name: string; needs: string | null; description: string }[] }>("/reports/templates"), refresh = useRefresh(), toast = useToast(), zoneList = useId();
  const [name, setName] = useState(s?.name ?? ""), [kind, setKind] = useState(s?.kind ?? "daily_summary"), [cron, setCron] = useState(s?.cron ?? toCron(BLANK)), [plan, setPlan] = useState<Plan>(() => (s ? toPlan(s.cron) : BLANK)), [tz, setTz] = useState(s?.timezone ?? me.timezone ?? "Europe/London"), [enabled, setEnabled] = useState(s?.enabled ?? true);
  const [template, setTemplate] = useState(s?.payload.template ?? "monthly_summary"), [format, setFormat] = useState(s?.payload.format ?? "pdf"), [error, setError] = useState<ApiError | null>(null), [busy, setBusy] = useState(false), [tried, setTried] = useState(false);
  const zones = useMemo(() => { try { return ["UTC", ...Intl.supportedValuesOf("timeZone")]; } catch { return ["UTC", "Europe/London"]; } }, []);
  const change = (x: Partial<Plan>) => { const p = { ...plan, ...x }; setPlan(p); if (p.every !== "custom") setCron(toCron(p)); };
  const problem = cronProblem(cron, tz), zoneProblem = validZone(tz) ? undefined : "Choose a time zone from the list, for example Europe/London.", runs = problem || zoneProblem ? [] : upcoming(cron, tz, 4), job = cat.data?.jobs.find((j) => j.kind === kind);
  async function save() {
    setTried(true); if (problem || zoneProblem || !name.trim()) return; setBusy(true); setError(null);
    try {
      await api(s ? `/schedules/${s.id}` : "/schedules", { method: s ? "PUT" : "POST", body: { name: name.trim(), kind, cron: cron.trim(), timezone: tz, enabled, payload: kind === "scheduled_report" ? { template, format } : s?.kind === kind ? s.payload : {} } });
      void refresh(...PATHS); toast(s ? "Schedule saved" : `${name.trim()} added`); onClose();
    } catch (e) { setError(e as ApiError); } finally { setBusy(false); }
  }
  const at = `${String(plan.hour).padStart(2, "0")}:${String(plan.minute).padStart(2, "0")}`;
  return (
    <Dialog open wide onClose={onClose} title={s ? "Edit schedule" : "New schedule"} footer={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" form="schedule-form" busy={busy}>{s ? "Save schedule" : "Add schedule"}</Button></>}>
      <form id="schedule-form" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }} className="grid gap-5 sm:grid-cols-2">
        <Field label="Name" required error={tried && !name.trim() ? "Give this schedule a name." : undefined}>{(p) => <Input {...p} value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Job" required help={job?.description}>{(p) => <Select {...p} value={kind} onChange={(e) => setKind(e.target.value)} options={(cat.data?.jobs ?? [{ kind, name: words(kind), schedulable: true }]).filter((j) => j.schedulable).map((j) => ({ value: j.kind, label: j.name }))} />}</Field>
        {kind === "scheduled_report" && <><Field label="Report" required help={reports.data?.items.find((t) => t.key === template)?.description ?? "Reports that cover the whole workspace."}>{(p) => <Select {...p} value={template} onChange={(e) => setTemplate(e.target.value)} options={(reports.data?.items ?? [{ key: template, name: words(template), needs: null }]).filter((t) => !t.needs).map((t) => ({ value: t.key, label: t.name }))} />}</Field><Field label="File format" required>{(p) => <Select {...p} value={format} onChange={(e) => setFormat(e.target.value)} options={["pdf", "docx", "csv", "json"]} />}</Field></>}
        <fieldset className="border-t border-line pt-4 sm:col-span-2"><legend className="sr-only">When it runs</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Runs" required>{(p) => <Select {...p} value={plan.every} options={EVERY} onChange={(e) => change({ every: e.target.value as Plan["every"], step: e.target.value === "minutes" ? 30 : 6, days: plan.days.length ? plan.days : BLANK.days })} />}</Field>
            {["daily", "weekly", "monthly"].includes(plan.every) && <Field label="At" required>{(p) => <Input {...p} type="time" value={at} onChange={(e) => { const [hour, minute] = e.target.value.split(":").map(Number); if (e.target.value) change({ hour, minute }); }} />}</Field>}
            {plan.every === "minutes" && <Field label="Interval" required>{(p) => <Select {...p} value={plan.step} onChange={(e) => change({ step: Number(e.target.value) })} options={["15", "20", "30"].map((v) => ({ value: v, label: `${v} minutes` }))} />}</Field>}
            {plan.every === "hours" && <Field label="Interval" required>{(p) => <Select {...p} value={plan.step} onChange={(e) => change({ step: Number(e.target.value) })} options={["2", "3", "4", "6", "8", "12"].map((v) => ({ value: v, label: `${v} hours` }))} />}</Field>}
            {["hours", "hourly"].includes(plan.every) && <Field label="Minutes past the hour" required>{(p) => <Select {...p} value={plan.minute} onChange={(e) => change({ minute: Number(e.target.value) })} options={Array.from({ length: 60 }, (_, i) => ({ value: String(i), label: String(i).padStart(2, "0") }))} />}</Field>}
            {plan.every === "monthly" && <Field label="Day of the month" required help={plan.date > 28 ? `Months without a ${ordinal(plan.date)} are skipped.` : undefined}>{(p) => <Select {...p} value={plan.date} onChange={(e) => change({ date: Number(e.target.value) })} options={Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: ordinal(i + 1) }))} />}</Field>}
            <Field label="Time zone" required error={zoneProblem}>{(p) => <><Input {...p} list={zoneList} value={tz} onChange={(e) => setTz(e.target.value.trim())} autoComplete="off" /><datalist id={zoneList}>{zones.map((z) => <option key={z} value={z} />)}</datalist></>}</Field>
          </div>
          {plan.every === "weekly" && <div role="group" aria-label="Weekdays" className="mt-4 flex flex-wrap gap-1.5">{[1, 2, 3, 4, 5, 6, 0].map((d) => { const on = plan.days.includes(d); return <button key={d} type="button" aria-pressed={on} aria-label={DAYS[d]} onClick={() => { const days = on ? plan.days.filter((x) => x !== d) : [...plan.days, d]; if (days.length) change({ days }); }} className={cx("h-9 min-w-12 rounded-md border px-2 text-label pointer-coarse:h-11", on ? "border-cyan bg-raised font-semibold" : "border-line-strong text-ink-2 hover:bg-hover")}>{DAYS[d].slice(0, 3)}</button>; })}</div>}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Cron expression" required error={problem} help="Minute, hour, day of month, month, day of week. You can edit this directly.">{(p) => <Input {...p} value={cron} maxLength={100} spellCheck={false} autoComplete="off" onChange={(e) => { setCron(e.target.value); setPlan(toPlan(e.target.value)); }} className="font-mono" />}</Field>
            <div><p className="mb-1.5 text-label font-medium">Next runs</p>{runs.length ? <><ul className="space-y-0.5 text-label tabular-nums text-ink-2">{runs.map((r) => <li key={+r}>{when(r, tz)}</li>)}</ul><p className="mt-1 text-cap text-ink-3">{describe(cron)}, {tz.replace(/_/g, " ")} time{!enabled && ". Off until you turn it on"}</p></> : <p className="text-label text-ink-3">Shown when the expression and time zone are valid.</p>}</div>
          </div>
        </fieldset>
        <div className="border-t border-line pt-4 sm:col-span-2"><Toggle label="Schedule is on" checked={enabled} onChange={setEnabled} /></div>
        {error && <div className="sm:col-span-2"><Notice tone="crit">{error.message}</Notice></div>}
      </form>
    </Dialog>
  );
}
