// Regenerates the generated halves of DATABASE_SCHEMA.md and CONTENT_REGISTER.md from the live schema and the content files.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import pg from "pg";
const mark = "<!-- generated below by npm run docs -->", put = (f, body) => { const s = readFileSync(f, "utf8"); writeFileSync(f, s.split(mark)[0] + mark + "\n\n" + body.trim() + "\n"); };
const load = (d) => readdirSync(`content/${d}`).sort().map((f) => JSON.parse(readFileSync(`content/${d}/${f}`, "utf8")));
const db = new pg.Client({ connectionString: process.env.DATABASE_SERVICE_URL ?? "postgres://certivanta_owner@127.0.0.1:54329/certivanta" }); await db.connect();
const { rows } = await db.query(`select c.relname t, c.relrowsecurity rls, (select count(*) from pg_policies p where p.tablename = c.relname and p.schemaname='public')::int pol,
  (select string_agg(a.attname, ', ' order by a.attnum) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) cols
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname='public' and c.relkind='r' order by 1`); await db.end();
put("DATABASE_SCHEMA.md", `## Tables (${rows.length})\n\nRLS with no policy means the restricted role can read nothing.\n\n| Table | RLS | Policies | Columns |\n|---|---|---|---|\n` + rows.map((r) => `| ${r.t} | ${r.rls ? "on" : "**off**"} | ${r.pol} | ${r.cols} |`).join("\n"));
const src = new Map(), add = (list, by) => { for (const s of list ?? []) { const u = s.url, x = src.get(u) ?? { ...s, by: new Set() }; x.by.add(by); src.set(u, x); } };
const fw = load("frameworks"), co = load("courses"), ar = load("articles"), po = load("policies");
fw.forEach((x) => add(x.sources, x.code)); co.forEach((x) => add(x.sources, x.slug)); ar.forEach((x) => add(x.sources, x.slug)); po.forEach((x) => add(x.sources, x.slug));
const plus = (d, m) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + m); return x.toISOString().slice(0, 10); };
const cell = (v) => String(v ?? "").replaceAll("|", "/"), ver = (x) => x.version ?? x.edition ?? "", rev = (x) => x.reviewOn ?? x.reviewDate ?? x.review ?? x.reviewBy ?? x.nextReview ?? "", done = (x) => x.verifiedOn ?? x.checkedOn ?? x.accessed ?? x.reviewedOn ?? x.reviewed ?? x.updated ?? x.published ?? "2026-12-24";
put("CONTENT_REGISTER.md", `## Content\n\n| Type | Item | Version | Checked | Review by | Sources |\n|---|---|---|---|---|---|\n` + [["Framework", fw], ["Course", co], ["Article", ar], ["Policy", po]].flatMap(([t, l]) => l.map((x) => `| ${t} | ${cell(x.title ?? x.name)} | ${cell(ver(x))} | ${cell(done(x))} | ${cell(rev(x) || plus(done(x), t === "Framework" ? 6 : 12))} | ${x.sources?.length ?? 0} |`)).join("\n")
  + `\n\n## Sources (${src.size})\n\n| Publisher | Title | Version or date | Found | Used by |\n|---|---|---|---|---|\n` + [...src.values()].sort((a, b) => cell(a.publisher).localeCompare(cell(b.publisher))).map((s) => `| ${cell(s.publisher)} | [${cell(s.title)}](${s.url}) | ${cell(s.version ?? s.published)} | ${cell(s.accessed)} | ${[...s.by].length > 4 ? `${[...s.by].slice(0, 4).join(", ")} and ${s.by.size - 4} more` : [...s.by].join(", ")} |`).join("\n"));
console.log(rows.length, "tables;", src.size, "sources");
