import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Band, Closing, Faqs, PageHead } from "@/components/site";
import { ApprovalRoute, FiveControls } from "@/components/tables";
import { JsonLd, LinkButton, More, Sources } from "@/components/ui";
import { appUrl, brand } from "@/lib/brand";
import { article, framework, seedCourses } from "@/lib/content";
import { fmtDate } from "@/lib/format";
import { siteService } from "@/lib/services";
import { meta, nonce, prices, priceText, vatText } from "@/lib/site";
type P = { params: Promise<{ service: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const s = siteService((await params).service); return s ? meta(s.name, s.description, `/${s.slug}`) : {}; }
export default async function Page({ params }: P) {
  const s = siteService((await params).service); if (!s) notFound(); const all = await prices(), mine = s.price.map((c) => all.find((p) => p.code === c)).filter((x) => !!x), fw = framework(({ "cyber-essentials": "cyber-essentials", "cyber-essentials-plus": "cyber-essentials-plus", "ai-governance": "ai-governance" } as Record<string, string>)[s.slug] ?? "");
  return <><PageHead crumbs={[{ href: "/services", label: "Services" }, { label: s.name }]} title={s.title} intro={s.intro}><LinkButton href={`/book?topic=${encodeURIComponent(s.interest)}`}>Book a consultation</LinkButton>{s.tool && <LinkButton kind="secondary" href={s.tool.href}>{s.tool.label}</LinkButton>}</PageHead>
    {s.slug === "cyber-essentials" && <section className="wrap pb-20"><h2 className="mb-7">The five controls, in plain English</h2><FiveControls /></section>}
    {s.slug === "ai-governance" && <section className="wrap max-w-4xl pb-20 lg:!mx-auto"><ApprovalRoute /></section>}
    <Band><div className="grid gap-10 lg:grid-cols-[1fr_1.7fr]"><h2>What you get</h2><dl className="grid gap-x-10 gap-y-7 sm:grid-cols-2">{s.get.map(([t, d]) => <div key={t} className="reveal border-t-2 border-ink pt-3"><dt className="font-display text-lg font-semibold">{t}</dt><dd className="mt-1 text-muted">{d}</dd></div>)}</dl></div></Band>
    <Band tone="page"><h2 className="mb-9">How it works</h2><ol className="grid gap-x-8 gap-y-8 md:grid-flow-col md:auto-cols-fr">{s.steps.map(([t, d], i) => <li key={t} className="reveal"><div className="mb-3 flex items-center gap-3" aria-hidden><span className="h-3 w-3 rounded-full bg-accent" /><span className={`h-0.5 flex-1 ${i === s.steps.length - 1 ? "bg-success" : "bg-line"}`} /></div><h3>{t}</h3><p className="mt-1.5 text-muted">{d}</p></li>)}</ol></Band>
    <Band><div className="grid gap-12 lg:grid-cols-2"><div><h2>What it costs</h2><ul className="mt-5 border-t">{mine.map((p) => <li key={p.code} className="flex items-baseline justify-between gap-5 border-b py-4"><span><span className="font-display text-lg font-medium">{p.name}</span><span className="block text-[0.95rem] text-muted">{p.description}</span></span><span className="whitespace-nowrap font-display text-lg font-semibold">{priceText(p)}</span></li>)}</ul><p className="small mt-3">Starting prices, confirmed in a written quote. {await vatText()} <Link className="link" href="/pricing">Full pricing</Link></p></div><div><h2>Where our work stops</h2><p className="mt-5 text-lg">{s.limits}</p></div></div></Band>
    {fw && <Band tone="page"><div className="grid gap-10 lg:grid-cols-[1fr_1.7fr]"><div><h2>Current facts</h2><p className="mt-3 text-muted">Last researched {fmtDate(fw.verifiedOn)}. Confirm anything you rely on with the source.</p></div><div><dl className="border-t">{fw.keyFacts.map((k) => <div key={k.label} className="grid gap-1 border-b py-4 sm:grid-cols-[12rem_1fr] sm:gap-6"><dt className="font-display font-medium">{k.label}</dt><dd className="text-muted">{k.value}</dd></div>)}</dl><details className="mt-4"><summary className="link min-h-6">Sources</summary><Sources items={fw.sources} /></details></div></div></Band>}
    <Band tone={fw ? "surface" : "page"}><div className="grid gap-12 lg:grid-cols-2"><div><h2 className="mb-5">Questions people ask</h2><Faqs items={s.faqs} /></div><div><h2 className="mb-5">Learn more</h2><ul className="border-t">{s.articles.map((a) => article(a)).filter((a) => !!a).map((a) => <li key={a.slug} className="border-b py-3"><Link className="link" href={`/blog/${a.slug}`}>{a.title}</Link></li>)}{s.courses.map((c) => seedCourses().find((x) => x.slug === c)).filter((c) => !!c).map((c) => <li key={c.slug} className="border-b py-3"><Link className="link" href={`/academy/${c.slug}`}>{c.title}</Link> <span className="small">course</span></li>)}</ul><div className="mt-5 flex flex-wrap gap-5">{s.related.map(([h, l]) => <More key={h} href={h}>{l}</More>)}</div></div></div></Band>
    <Closing interest={s.interest} second={s.tool} /><JsonLd nonce={await nonce()} data={{ "@context": "https://schema.org", "@type": "Service", name: s.name, description: s.description, url: `${appUrl()}/${s.slug}`, areaServed: "GB", provider: { "@type": "Organization", name: brand.name } }} /></>;
}

