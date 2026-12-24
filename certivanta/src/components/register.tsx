import Link from "next/link";
import { ActionForm, Area, Input, Select, Tick, type FormAction } from "./client";
import { QuestionPicker, type PickQuestion } from "./question-picker";
import { Empty, LinkButton, ModuleStatus, Status } from "./ui";
import { fmtDate, fmtDateTime, gbp, plural, today } from "@/lib/format";
import type { Field, Module } from "@/lib/modules";
import { display, type Rec } from "@/lib/records";

const late = (m: Module, f: Field, v: unknown, r: Rec) => f.type === "date" && typeof v === "string" && v < today() && /due_date|expires_on|review_date|supported_until|next_review/.test(f.name) && !["done", "verified", "closed", "superseded", "retired"].includes(r.status);
export function Cell({ m, f, r }: { m: Module; f: Field; r: Rec }) {
  const v = r[f.name]; if (v === null || v === undefined || v === "") return null;
  if (f.options?.some((o) => o.tone)) return <ModuleStatus m={m} name={f.name} value={v} />;
  if (late(m, f, v, r)) return <Status tone="bad">{fmtDate(v)} (passed)</Status>;
  if (f.type === "money") return <span className="tabular-nums">{gbp(v)}</span>;
  return <>{display(m, f.name, v)}</>;
}
export type Search = Record<string, string | undefined>;
const link = (base: string, p: Search, over: Search) => { const u = new URLSearchParams(Object.entries({ ...p, ...over }).filter((e): e is [string, string] => !!e[1])); return `${base}${u.size ? `${base.includes("?") ? "&" : "?"}${u}` : ""}`; };
export function RegisterList({ m, base, rows, total, page, pages, params, canWrite, api }: { m: Module; base: string; rows: Rec[]; total: number; page: number; pages: number; params: Search; canWrite: boolean; api: string }) {
  const cols = m.fields.filter((f) => f.list && f.name !== m.titleField), filters = m.fields.filter((f) => f.filter), searching = !!params.q || filters.some((f) => params[f.name]), owner = m.owner !== false;
  return <>
    <form method="get" role="search" className="mb-4 flex flex-wrap items-end gap-3">
      <div className="min-w-48 flex-1 basis-56"><label htmlFor="q" className="text-[0.84rem] text-muted">Search {m.title.toLowerCase()}</label><input id="q" name="q" type="search" defaultValue={params.q} className="control" /></div>
      {filters.map((f) => <div key={f.name} className="min-w-36"><label htmlFor={`x-${f.name}`} className="text-[0.84rem] text-muted">{f.label}</label><select id={`x-${f.name}`} name={f.name} defaultValue={params[f.name] ?? ""} className="control"><option value="">Any</option>{f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></div>)}
      {params.archived && <input type="hidden" name="archived" value="1" />}<button className="btn btn-secondary">Apply</button>{searching && <LinkButton kind="quiet" href={link(base, {}, { archived: params.archived })}>Clear</LinkButton>}
    </form>
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[0.9rem]"><p role="status" className="text-muted">{plural(total, params.archived ? `archived ${m.singular}` : m.singular)}{pages > 1 && `, page ${page} of ${pages}`}</p><div className="flex flex-wrap gap-x-4"><Link className="link inline-flex min-h-6 items-center" href={link(base, {}, { archived: params.archived ? undefined : "1" })}>{params.archived ? "Show current" : "Show archived"}</Link>{total > 0 && (["csv", "xlsx"] as const).map((x) => <a key={x} className="link inline-flex min-h-6 items-center" href={link(api, { ...params, page: undefined }, { format: x })}>Export {x === "csv" ? "CSV" : "Excel"}</a>)}</div></div>
    {rows.length ? <div className="panel scroll-x"><table className="grid-table stack-table"><caption className="sr-only">{m.title}</caption><thead><tr><th scope="col">{m.fields.find((f) => f.name === m.titleField)!.label}</th>{cols.map((f) => <th key={f.name} scope="col">{f.label}</th>)}{m.computed?.map((c) => <th key={c.name} scope="col">{c.label}</th>)}{owner && <th scope="col">{m.scope === "org" ? "Owner" : "Assigned to"}</th>}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id}><td className="primary min-w-52"><Link className="link font-display font-medium" href={`${base}/${r.id}`}>{r[m.titleField]}</Link><span className="data block">{r.ref}</span></td>{cols.map((f) => <td key={f.name} data-label={f.label}><Cell m={m} f={f} r={r} /></td>)}{m.computed?.map((c) => { const v = r[c.name]; return <td key={c.name} data-label={c.label} className="whitespace-nowrap tabular-nums">{v instanceof Date ? fmtDateTime(v) : /benefit|gross/.test(c.name) ? gbp(v) : v}{c.name.endsWith("_score") && Number(v) >= 15 && <span className="ml-2"><Status tone="bad">High</Status></span>}</td>; })}{owner && <td data-label={m.scope === "org" ? "Owner" : "Assigned to"}>{r.owner_name ?? <span className="text-muted">Nobody yet</span>}</td>}</tr>)}</tbody></table></div>
      : searching || params.archived ? <Empty title={params.archived ? "Nothing archived" : "Nothing matches"}>{searching ? "Try fewer filters or a shorter search." : "Records you archive are kept here and can be restored."}</Empty> : <Empty title={`No ${m.title.toLowerCase()} yet`} action={canWrite && <LinkButton href={`${base}/new`}>Add {/^[aeiou]/i.test(m.singular) ? "an" : "a"} {m.singular}</LinkButton>}>{m.empty}</Empty>}
    {pages > 1 && <nav aria-label="Pages" className="mt-4 flex gap-2">{page > 1 && <LinkButton kind="secondary" href={link(base, params, { page: String(page - 1) })}>Previous</LinkButton>}{page < pages && <LinkButton kind="secondary" href={link(base, params, { page: String(page + 1) })}>Next</LinkButton>}</nav>}
  </>;
}
const scale = { likelihood: ["Rare", "Unlikely", "Possible", "Likely", "Almost certain"], impact: ["Negligible", "Minor", "Moderate", "Major", "Severe"] };
export function FieldInput({ f, v, people, questions }: { f: Field; v: any; people: { value: string; label: string }[]; questions: PickQuestion[] }) {
  const c = { name: f.name, label: f.label, help: f.help, required: f.required, optional: true };
  if (f.type === "textarea") return <Area {...c} defaultValue={v ?? ""} />;
  if (f.type === "select") return <Select {...c} options={f.options!} blank={f.required || f.default ? undefined : "Not set"} defaultValue={v ?? ""} />;
  if (f.type === "scale") return <Select {...c} options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n}: ${(f.name.includes("likelihood") ? scale.likelihood : scale.impact)[n - 1]}` }))} defaultValue={String(v ?? 3)} />;
  if (f.type === "tristate") return <Select {...c} options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]} blank="Not known" defaultValue={v === true ? "yes" : v === false ? "no" : ""} />;
  if (f.type === "bool") return <div className="self-end pb-2"><Tick name={f.name} label={f.label} help={f.help} defaultChecked={!!v} /></div>;
  if (f.type === "person") return <Select {...c} options={people} blank="Not set" defaultValue={v ?? ""} />;
  if (f.type === "questions") return <QuestionPicker name={f.name} label={f.label} questions={questions} initial={v ?? []} />;
  return <Input {...c} type={f.type === "number" || f.type === "money" ? "number" : f.type} step={f.type === "money" ? "0.01" : f.type === "number" ? "any" : undefined} min={f.type === "money" ? 0 : f.min} max={f.max} defaultValue={v ?? ""} />;
}
export function RegisterForm({ m, r, people, questions = [], action, extra, fields = m.fields, showOwner = true }: { m: Module; r?: Partial<Rec>; people: { value: string; label: string }[]; questions?: PickQuestion[]; action: FormAction; extra?: React.ReactNode; fields?: Field[]; showOwner?: boolean }) {
  const groups = [...new Set(fields.map((f) => f.group ?? ""))], wide = (f: Field) => ["textarea", "questions"].includes(f.type) || f.name === m.titleField;
  return <ActionForm action={action} submit={r?.id ? "Save changes" : `Add ${m.singular}`} className="grid max-w-3xl gap-8">{r?.updated_at && <input type="hidden" name="_seen" value={new Date(r.updated_at).getTime()} />}
    {groups.map((g, i) => <fieldset key={g} className="grid gap-5 sm:grid-cols-2">{g ? <legend className="mb-4 w-full border-b pb-2 font-display text-lg font-semibold">{g}</legend> : <legend className="sr-only">Details</legend>}{fields.filter((f) => (f.group ?? "") === g).map((f) => <div key={f.name} className={wide(f) ? "sm:col-span-2" : ""}><FieldInput f={f} v={r && f.name in r ? r[f.name] : f.default} people={people} questions={questions} /></div>)}{i === 0 && <>{showOwner && m.owner !== false && <Select name={m.scope === "org" ? "owner_id" : "assignee_id"} label={m.scope === "org" ? "Owner" : "Assigned to"} options={people} blank="Nobody yet" defaultValue={(m.scope === "org" ? r?.owner_id : r?.assignee_id) ?? ""} />}{extra}</>}</fieldset>)}
  </ActionForm>;
}
export function RecordFacts({ m, r, skip = [] }: { m: Module; r: Rec; skip?: string[] }) {
  const fs = m.fields.filter((f) => f.name !== m.titleField && f.type !== "questions" && f.type !== "person" && !skip.includes(f.name) && r[f.name] !== null && r[f.name] !== ""), long = fs.filter((f) => f.type === "textarea"), short = fs.filter((f) => f.type !== "textarea");
  return <><dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">{m.owner !== false && <div><dt className="small">{m.scope === "org" ? "Owner" : "Assigned to"}</dt><dd>{r.owner_name ?? "Nobody yet"}</dd></div>}{short.map((f) => <div key={f.name} className="min-w-0 break-words"><dt className="small">{f.label}</dt><dd>{f.type === "url" ? <a className="link" href={r[f.name]} rel="noopener noreferrer nofollow" target="_blank">Open link<span className="sr-only"> (new tab)</span></a> : <Cell m={m} f={f} r={r} />}</dd></div>)}</dl>
    {long.length > 0 && <dl className="mt-6 grid gap-5">{long.map((f) => <div key={f.name}><dt className="small">{f.label}</dt><dd className="max-w-[70ch] whitespace-pre-wrap break-words">{r[f.name]}</dd></div>)}</dl>}</>;
}
