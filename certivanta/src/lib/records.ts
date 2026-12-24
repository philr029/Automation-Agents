import "server-only";
import { z } from "zod";
import type { Query } from "./db";
import type { Module } from "./modules";
import { cap } from "./modules";
import { fmtDate, fmtDateTime, today } from "./format";

export type Rec = Record<string, any> & { id: string; ref: string };
export class UserError extends Error {}
const PAGE = 50;
const id = z.uuid();
export const isId = (v: unknown): v is string => id.safeParse(v).success;

/** Column names only ever come from the module registry, never from a request. */
function columns(m: Module) {
  const extra = m.key === "ai-use-cases" ? ", (coalesce(t.annual_benefit,0) - coalesce(t.annual_cost,0))::numeric as net_benefit" : "";
  const owner = m.scope === "org" && m.owner !== false;
  return { select: `t.*${extra}${owner ? ", o.name as owner_name" : m.scope === "platform" ? ", u.name as owner_name" : ""}`,
    from: `${m.table} t ${owner ? "left join people o on o.id = t.owner_id" : m.scope === "platform" ? "left join users u on u.id = t.assignee_id" : ""}` };
}
export type ListParams = { q?: string; page?: number; archived?: boolean; filters?: Record<string, string>; all?: boolean };
export async function listRecords(q: Query, m: Module, p: ListParams = {}) {
  const where = [p.archived ? "t.archived_at is not null" : "t.archived_at is null"], args: unknown[] = [];
  if (p.q?.trim()) {
    args.push(`%${p.q.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&")}%`);
    const cols = ["ref", ...m.fields.filter((f) => ["text", "textarea", "email"].includes(f.type)).map((f) => f.name)];
    where.push(`(${cols.map((c) => `t.${c}::text ilike $${args.length}`).join(" or ")})`);
  }
  for (const f of m.fields.filter((f) => f.filter)) {
    const v = p.filters?.[f.name];
    if (v && f.options!.some((x) => x.value === v)) { args.push(v); where.push(`t.${f.name} = $${args.length}`); }
  }
  const c = columns(m), w = where.join(" and ");
  const [{ n } = { n: 0 }] = await q<{ n: number }>(`select count(*) as n from ${m.table} t where ${w}`, args);
  const page = Math.max(1, Math.min(p.page ?? 1, Math.max(1, Math.ceil(n / PAGE))));
  const rows = await q<Rec>(`select ${c.select} from ${c.from} where ${w} order by ${m.sort ? m.sort.split(",").map((s) => "t." + s.trim()).join(",") + "," : ""} t.created_at desc, t.id limit ${p.all ? 10000 : PAGE} offset ${p.all ? 0 : (page - 1) * PAGE}`, args);
  return { rows, total: n, page, pages: Math.max(1, Math.ceil(n / PAGE)) };
}
export async function getRecord(q: Query, m: Module, rid: string) {
  if (!isId(rid)) return null;
  const c = columns(m);
  return (await q<Rec>(`select ${c.select} from ${c.from} where t.id = $1`, [rid]))[0] ?? null;
}

const realDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => { const x = new Date(d + "T00:00:00Z"); return !isNaN(+x) && x.toISOString().startsWith(d); });
export function parseForm(m: Module, form: FormData) {
  const values: Record<string, unknown> = {}, errors: Record<string, string> = {};
  for (const f of m.fields) {
    const raw = form.get(f.name), s = typeof raw === "string" ? raw.trim() : "";
    let v: unknown = s === "" ? null : s;
    const bad = (msg: string) => { errors[f.name] = msg; };
    if (f.type === "bool") v = raw === "on" || raw === "true";
    else if (f.type === "tristate") v = s === "yes" ? true : s === "no" ? false : null;
    else if (f.type === "questions") v = form.getAll(f.name).filter((x): x is string => typeof x === "string" && /^[A-Z0-9-]{3,20}$/.test(x)).slice(0, 200);
    else if (v === null) { if (f.required) bad(`Enter ${f.label.toLowerCase()}`); else if (f.default !== undefined) v = f.default; }
    else if (["number", "money", "scale"].includes(f.type)) {
      const n = Number(s), min = f.type === "scale" ? 1 : f.min ?? (f.type === "money" ? 0 : -1e9), max = f.type === "scale" ? 5 : f.max ?? 9_999_999;
      if (!Number.isFinite(n) || n < min || n > max || (f.type === "scale" && !Number.isInteger(n))) bad(`Enter a number between ${min} and ${max}`); else v = n;
    } else if (f.type === "date") { if (!realDate.safeParse(s).success) bad("Enter a real date"); }
    else if (f.type === "select") { if (!f.options!.some((x) => x.value === s)) bad("Choose one of the options"); }
    else if (f.type === "person") { if (!isId(s)) bad("Choose a person"); }
    else if (f.type === "email") { if (!z.email().safeParse(s).success) bad("Enter an email address like name@company.co.uk"); }
    else if (f.type === "url") { if (!z.url({ protocol: /^https?$/ }).safeParse(s).success) bad("Enter a link starting with https://"); }
    else if (s.length > (f.type === "textarea" ? 20000 : 300)) bad(`Keep this under ${f.type === "textarea" ? "20,000" : "300"} characters`);
    values[f.name] = v;
  }
  if (m.scope === "org" && m.owner !== false) { const v = form.get("owner_id"); values.owner_id = isId(v) ? v : null; }
  if (m.scope === "platform") { const v = form.get("assignee_id"); values.assignee_id = isId(v) ? v : null; }
  return { values, errors };
}
/** Rules that need more than one field, or the state of the record being changed. */
export function checkRules(m: Module, v: Record<string, any>, before: Rec | null): Record<string, string> {
  const e: Record<string, string> = {};
  if (m.key === "risks") {
    if (v.residual_likelihood * v.residual_impact > v.likelihood * v.impact) e.residual_likelihood = "Risk after controls cannot be higher than risk before them";
    if (v.status === "accepted" && before?.status !== "accepted") e.status = "Use Accept this risk on the risk page, so the decision is recorded against a name";
  }
  if (m.key === "audits") {
    if (v.planned_start && v.planned_end && v.planned_end < v.planned_start) e.planned_end = "The end date is before the start date";
    if (["in_progress", "reporting"].includes(v.status) && !v.independence_confirmed && !v.conflict_note) e.independence_confirmed = "Confirm independence, or record the conflict and how you are handling it, before starting";
    if (v.status === "closed" && before?.status !== "closed") e.status = "Use Close audit on the audit page. It checks that findings are dealt with";
  }
  if (m.key === "findings" && v.status === "closed" && before?.status !== "closed") {
    if (["major", "minor"].includes(v.type) && !v.root_cause) e.root_cause = "Record the root cause before closing a nonconformity";
    if (!v.closure_note) e.closure_note = "Say what shows this is fixed";
  }
  if (m.key === "ai-use-cases" && v.approval === "approved") {
    if (v.risk_class === "unassessed" || v.risk_class === "prohibited") e.risk_class = "Assess the risk before approving. Prohibited uses cannot be approved";
    if (!v.human_oversight) e.human_oversight = "Name who checks the output before approving";
    if (v.personal_data && ["not_assessed", "required"].includes(v.dpia_status)) e.dpia_status = "Finish or rule out the impact assessment before approving a use of personal data";
  }
  if (m.key === "incidents" && v.status === "closed" && v.personal_data && !v.regulator_assessed) e.regulator_assessed = "Record the reporting decision before closing an incident that may involve personal data";
  if (m.key === "deals" && v.stage === "lost" && !v.lost_reason) e.lost_reason = "Say why, so you can learn from it";
  if (m.key === "invoices" && v.status === "paid" && !v.paid_on) e.paid_on = "Enter the date it was paid";
  return e;
}
export async function saveRecord(q: Query, m: Module, orgId: string | null, userId: string, values: Record<string, unknown>, rid?: string) {
  const v = { ...values };
  if (m.key === "actions") v.completed_at = ["done", "verified"].includes(v.status as string) ? new Date() : null;
  if (m.key === "deals" && ["won", "lost"].includes(v.stage as string)) v.closed_on ??= today();
  const cols = Object.keys(v), args = Object.values(v);
  if (rid) {
    const [r] = await q<Rec>(`update ${m.table} set ${cols.map((c, i) => `${c} = $${i + 1}`).join(", ")} where id = $${cols.length + 1} and archived_at is null returning *`, [...args, rid]);
    if (!r) throw new UserError("That record was not found, or you do not have permission to change it.");
    return r;
  }
  if (m.key === "incidents") { cols.push("reported_by"); args.push(userId); }
  const [{ ref }] = (await q("select next_ref($1, $2) as ref", [orgId, m.prefix])) as [{ ref: string }];
  cols.push("ref", "created_by"); args.push(ref, userId);
  if (m.scope === "org") { cols.push("org_id"); args.push(orgId); }
  return (await q<Rec>(`insert into ${m.table} (${cols.join(", ")}) values (${cols.map((_, i) => "$" + (i + 1)).join(", ")}) returning *`, args))[0]!;
}
export async function setArchived(q: Query, m: Module, rid: string, archived: boolean) {
  const r = await q(`update ${m.table} set archived_at = ${archived ? "now()" : "null"} where id = $1 returning id`, [rid]);
  if (!r.length) throw new UserError("That record was not found, or you do not have permission to change it.");
}
export function display(m: Module, name: string, v: unknown): string {
  const f = m.fields.find((x) => x.name === name);
  if (v === null || v === undefined || v === "") return "";
  if (f?.options) return f.options.find((x) => x.value === v)?.label ?? cap(String(v));
  if (f?.type === "date") return fmtDate(v as string);
  if (v instanceof Date) return fmtDateTime(v);
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return v.join(", ");
  return String(v);
}
/** Rows for CSV and Excel. */
export function exportTable(m: Module, rows: Rec[]) {
  const cols = [{ name: "ref", label: "Ref" }, ...m.fields.filter((f) => f.type !== "person"), ...(m.computed ?? []), ...(m.owner === false ? [] : [{ name: "owner_name", label: m.scope === "org" ? "Owner" : "Assigned to" }]), { name: "created_at", label: "Created" }];
  return { header: cols.map((c) => c.label), rows: rows.map((r) => cols.map((c) => { const v = r[c.name]; return typeof v === "number" ? v : display(m, c.name, v); })) };
}
/** Escapes CSV and neutralises cells a spreadsheet would run as a formula. */
export const csvCell = (v: string | number) => { if (typeof v === "number") return String(v); const s = /^[=+\-@\t\r]/.test(v) ? "'" + v : v; return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
export const toCsv = (t: { header: string[]; rows: (string | number)[][] }) => "\uFEFF" + [t.header, ...t.rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
