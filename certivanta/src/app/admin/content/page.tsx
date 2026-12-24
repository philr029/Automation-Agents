import { ActionForm, Area } from "@/components/client";
import { Head, Panel } from "@/components/ui";
import { dbFor, requirePlatform } from "@/lib/auth";
import { articles, frameworks, kbArticles } from "@/lib/content";
import { fmtDate, today } from "@/lib/format";
import { saveContent } from "../actions";
export const metadata = { title: "Website content" };
export default async function Page() { const s = await requirePlatform(true), rows = await dbFor(s, (q) => q("select * from site_content order by key")), t = today(); return <><Head title="Website content" /><div className="grid gap-6"><Panel title="Words you can change here"><ActionForm action={saveContent} submit="Save" className="grid max-w-2xl gap-5">{rows.map((r) => <Area key={r.key} name={r.key} label={r.label} rows={r.value.length > 90 ? 4 : 2} defaultValue={r.value} />)}</ActionForm></Panel><Panel title="Articles and review dates"><p className="mb-3 text-muted">Articles, help pages and assessment questions are files in the content folder, so each change is reviewed before it goes live. CONTENT_REGISTER.md lists the sources.</p><ul className="divide-y">{articles().map((a) => <li key={a.slug} className="flex flex-wrap justify-between gap-3 py-2"><a className="link" href={`/blog/${a.slug}`}>{a.title}</a><span className={`small ${a.reviewBy < t ? "text-ink-danger" : ""}`}>Review by {fmtDate(a.reviewBy)}</span></li>)}</ul><p className="small mt-4">{frameworks().length} assessments and {kbArticles().length} help pages.</p></Panel></div></>; }
