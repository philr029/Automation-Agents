import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Band, Closing, Faqs } from "@/components/site";
import { Crumbs, JsonLd, Md, More, slugify, Sources } from "@/components/ui";
import { appUrl, brand } from "@/lib/brand";
import { article, articles } from "@/lib/content";
import { fmtDate } from "@/lib/format";
import { siteServices } from "@/lib/services";
import { crumbLd, meta, nonce } from "@/lib/site";
type P = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const a = article((await params).slug); if (!a) return {}; const m = meta(a.title, a.description, `/blog/${a.slug}`); return { ...m, openGraph: { ...m.openGraph, type: "article", publishedTime: a.published } as Metadata["openGraph"] }; }
export default async function Page({ params }: P) {
  const a = article((await params).slug); if (!a) notFound(); const n = await nonce(), crumbs = [{ href: "/", label: "Home" }, { href: "/blog", label: "Articles" }, { label: a.title }], heads = [...a.body.matchAll(/^## (.+)$/gm)].map((m) => m[1]!), svc = a.relatedServices.map((s) => (s === "iso" ? ["/iso", "ISO consultancy"] : s === "academy" ? ["/academy", "Training Academy"] : s === "software" ? ["/software", "Compliance software"] : [`/${s}`, siteServices.find((x) => x.slug === s)?.name ?? s]) as [string, string]), next = articles().filter((x) => x.slug !== a.slug).sort((x, y) => Number(y.category === a.category) - Number(x.category === a.category)).slice(0, 3);
  return <><article className="wrap pb-16 pt-8 sm:pt-12"><Crumbs items={crumbs} /><header className="max-w-4xl"><h1>{a.title}</h1><p className="lead mt-5">{a.description}</p><p className="small mt-5">By the <Link className="link" href="/about#editorial">{brand.name} editorial team</Link>. Researched {fmtDate(a.published)}, next review {fmtDate(a.reviewBy)}. {a.readMinutes} minute read.</p></header>
    <div className="mt-10 grid gap-12 border-t pt-10 lg:grid-cols-[1fr_17rem]"><Md src={a.body} /><aside className="order-first lg:order-none"><nav aria-label="On this page" className="lg:sticky lg:top-28"><p className="mb-2 font-display font-medium">On this page</p><ul className="border-l">{heads.map((h) => <li key={h}><a className="block py-1.5 pl-4 text-[0.93rem] text-muted hover:text-link hover:underline" href={`#${slugify(h)}`}>{h}</a></li>)}</ul><p className="mb-1 mt-7 font-display font-medium">Related services</p><ul>{svc.map(([h, l]) => <li key={h} className="py-1"><More href={h}>{l}</More></li>)}</ul></nav></aside></div></article>
    <Band><div className="grid gap-12 lg:grid-cols-2"><div><h2 className="mb-5">Common questions</h2><Faqs items={a.faqs} /></div><div><h2 className="mb-3">Sources</h2><Sources items={a.sources} /><p className="small mt-4">General information, not legal advice. Rules change, so check the source before you act.</p></div></div></Band><Band tone="page"><h2 className="mb-5">Read next</h2><ul className="border-t">{next.map((x) => <li key={x.slug} className="border-b py-4"><Link className="font-display text-lg font-medium hover:text-link hover:underline" href={`/blog/${x.slug}`}>{x.title}</Link></li>)}</ul></Band><Closing />
    <JsonLd nonce={n} data={crumbLd(crumbs)} /><JsonLd nonce={n} data={{ "@context": "https://schema.org", "@type": "Article", headline: a.title, description: a.description, datePublished: a.published, dateModified: a.published, author: { "@type": "Organization", name: `${brand.name} editorial team`, url: `${appUrl()}/about#editorial` }, publisher: { "@type": "Organization", name: brand.name }, mainEntityOfPage: `${appUrl()}/blog/${a.slug}`, citation: a.sources.map((s) => s.url) }} /></>;
}
