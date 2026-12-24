import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Band, Closing, PageHead } from "@/components/site";
import { JsonLd, LinkButton, Sources } from "@/components/ui";
import { appUrl, brand } from "@/lib/brand";
import type { Course } from "@/lib/content-schema";
import { asService } from "@/lib/db";
import { fmtDate, gbp } from "@/lib/format";
import { meta, nonce } from "@/lib/site";
type P = { params: Promise<{ slug: string }> };
const get = cache(async (slug: string) => (await asService((q) => q("select * from courses where slug = $1 and status = 'published'", [slug])))[0]);
export async function generateMetadata({ params }: P): Promise<Metadata> { const c = await get((await params).slug); return c ? meta(`${c.title} course`, c.content.summary, `/academy/${c.slug}`) : {}; }
export default async function Page({ params }: P) {
  const r = await get((await params).slug); if (!r) notFound(); const c = r.content as Course, more = await asService((q) => q("select slug, title from courses where status = 'published' and category = $1 and slug <> $2 order by flagship desc, title limit 4", [r.category, r.slug]));
  return <><PageHead crumbs={[{ href: "/academy", label: "Training Academy" }, { label: c.title }]} title={c.title} intro={c.summary} aside={<dl className="panel grid grid-cols-2 gap-5 p-6">{[["Level", c.level], ["Time", `About ${c.minutes} minutes`], ["Lessons", c.lessons.length], ["Pass mark", `${r.pass_mark}%, up to ${r.max_attempts} attempts`], ["Refresher", r.refresher_months ? `Every ${r.refresher_months} months` : "Not needed"], ["Price", `${gbp(r.price_pence / 100)} per person`]].map(([k, v]) => <div key={k}><dt className="small">{k}</dt><dd className="font-display font-medium">{v}</dd></div>)}</dl>}><LinkButton href={`/contact?topic=${encodeURIComponent(`Course: ${c.title}`)}`}>Enquire about this course</LinkButton></PageHead>
    <Band><div className="grid gap-12 lg:grid-cols-2"><div><h2>By the end you will be able to</h2><ul className="mt-5 border-t">{c.objectives.map((o) => <li key={o} className="border-b py-3">{o}</li>)}</ul><h2 className="mt-10">Who it is for</h2><p className="mt-3 text-muted">{c.audience}</p></div><div><h2>Lessons</h2><ol className="mt-5 border-t">{c.lessons.map((l) => <li key={l.slug} className="flex justify-between gap-4 border-b py-3"><span className="font-display font-medium">{l.title}</span><span className="small whitespace-nowrap">{l.minutes} min</span></li>)}<li className="flex justify-between gap-4 border-b py-3"><span className="font-display font-medium">Assessment</span><span className="small">{c.assessment.length} questions</span></li></ol><p className="small mt-3">Includes to take away: {c.resources.map((x) => x.title).join(", ")}.</p></div></div></Band>
    <Band tone="page"><div className="grid gap-12 lg:grid-cols-2"><div><h2>Sources</h2><p className="mt-2 text-muted">Content last researched {fmtDate(c.reviewedOn)}.</p><Sources items={c.sources} /></div><div><h2>Related courses</h2><ul className="mt-4 border-t">{more.map((m) => <li key={m.slug} className="border-b py-3"><Link className="link" href={`/academy/${m.slug}`}>{m.title}</Link></li>)}</ul><p className="mt-6 text-muted">The certificate records completion of a {brand.academy} course. It is not an accredited qualification.</p></div></div></Band><Closing interest={`Training: ${c.title}`} />
    <JsonLd nonce={await nonce()} data={{ "@context": "https://schema.org", "@type": "Course", name: c.title, description: c.summary, url: `${appUrl()}/academy/${r.slug}`, provider: { "@type": "Organization", name: brand.name, url: appUrl() }, offers: { "@type": "Offer", category: "Paid", price: (r.price_pence / 100).toFixed(2), priceCurrency: "GBP" }, hasCourseInstance: { "@type": "CourseInstance", courseMode: "Online", courseWorkload: `PT${c.minutes}M` } }} /></>;
}
