import "server-only";
import type { OrgSession } from "./auth";
import { dbFor } from "./auth";
import { questionIndex } from "./content";
import type { Query } from "./db";
import { linkable, moduleByKey } from "./modules";
import { isId } from "./records";
export const peopleOptions = async (q: Query) => (await q("select id, name, department from people where archived_at is null and status <> 'left' order by name")).map((p) => ({ value: p.id as string, label: p.department ? `${p.name} (${p.department})` : (p.name as string) }));
export const orgQuestions = async (q: Query) => { const codes = (await q("select code from org_frameworks")).map((r) => r.code); return [...questionIndex().values()].filter((x) => codes.includes(x.framework)).map((x) => ({ id: x.id, text: x.text, framework: x.frameworkName })); };
const table = (type: string) => (type === "policies" ? { table: "policies", title: "Policies", col: "title" } : (() => { const m = moduleByKey("org", type); return m && linkable.includes(type) ? { table: m.table, title: m.title, col: m.titleField } : null; })());
export async function linksFor(q: Query, type: string, id: string) {
  const out: { type: string; id: string; ref: string; title: string; group: string }[] = [];
  for (const l of await q("select a_type, a_id, b_type, b_id from record_links where (a_type = $1 and a_id = $2) or (b_type = $1 and b_id = $2)", [type, id])) { const a = l.a_type === type && l.a_id === id, t = table(a ? l.b_type : l.a_type), oid = a ? l.b_id : l.a_id; if (!t) continue; const [r] = await q(`select ref, ${t.col} as title from ${t.table} where id = $1`, [oid]); if (r) out.push({ type: a ? l.b_type : l.a_type, id: oid, ref: r.ref, title: r.title, group: t.title }); }
  return out;
}
export async function linkOptions(q: Query, self: string) { const out: { group: string; items: { value: string; label: string }[] }[] = []; for (const k of linkable) { const t = table(k)!; const rows = await q(`select id, ref, ${t.col} as title from ${t.table} where archived_at is null order by created_at desc limit 150`); const items = rows.filter((r) => r.id !== self).map((r) => ({ value: `${k}:${r.id}`, label: `${r.ref} ${r.title}` })); if (items.length) out.push({ group: t.title, items }); } return out; }
export async function linkTarget(q: Query, v: string) { const [k, id] = v.split(":"); const t = table(k ?? ""); if (!t || !isId(id)) return null; return (await q(`select id from ${t.table} where id = $1`, [id])).length ? { type: k!, id: id! } : null; }
export const inOrg = dbFor as <T>(s: OrgSession, fn: (q: Query) => Promise<T>) => Promise<T>;
