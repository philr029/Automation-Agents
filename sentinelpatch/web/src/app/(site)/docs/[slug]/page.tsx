import Link from "next/link";
import { notFound } from "next/navigation";
import { cx, Markdown } from "@/components/ui";
import { docs } from "@/lib/docs";
type P = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: P) { const { slug } = await params; return { title: Object.hasOwn(docs, slug) ? docs[slug]!.title : "Not found" }; }
export default async function Doc({ params }: P) { const { slug } = await params; if (!Object.hasOwn(docs, slug)) notFound(); const d = docs[slug]!; return <div className="grid gap-10 py-12 lg:grid-cols-[14rem_1fr]"><nav aria-label="Documentation" className="order-2 self-start lg:order-1"><ul className="grid gap-1">{Object.entries(docs).map(([k, x]) => <li key={k}><Link href={`/docs/${k}`} aria-current={k === slug ? "page" : undefined} className={cx("flex min-h-10 items-center rounded-lg px-3 text-sm", k === slug ? "bg-soft font-medium text-accent" : "text-muted hover:text-ink")}>{x.title}</Link></li>)}</ul></nav><article className="order-1 min-w-0 lg:order-2"><h1>{d.title}</h1><div className="mt-6"><Markdown text={d.body} /></div></article></div>; }
