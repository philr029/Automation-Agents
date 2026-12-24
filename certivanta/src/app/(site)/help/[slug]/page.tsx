import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHead } from "@/components/site";
import { Md } from "@/components/ui";
import { kbArticles } from "@/lib/content";
import { meta } from "@/lib/site";
type P = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> { const { slug } = await params, a = kbArticles().find((x) => x.slug === slug); return a ? meta(a.title, a.summary, `/help/${a.slug}`) : {}; }
export default async function Page({ params }: P) { const { slug } = await params, a = kbArticles().find((x) => x.slug === slug); if (!a) notFound(); return <><PageHead crumbs={[{ href: "/help", label: "Help centre" }, { label: a.title }]} title={a.title} intro={a.summary} /><div className="wrap grid gap-12 border-t py-12 lg:grid-cols-[1fr_18rem]"><Md src={a.body} /><aside><p className="mb-2 font-display font-medium">Also in {a.category.toLowerCase()}</p><ul>{kbArticles().filter((x) => x.category === a.category && x.slug !== slug).map((x) => <li key={x.slug} className="py-1.5"><Link className="link" href={`/help/${x.slug}`}>{x.title}</Link></li>)}</ul><p className="mt-6">Still stuck? <Link className="link" href="/support">Contact support</Link></p></aside></div></>; }
