import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Band, Closing, PageHead } from "@/components/site";
import { LinkButton, Note, Sources } from "@/components/ui";
import { articles, framework, isoFrameworks } from "@/lib/content";
import { fmtDate } from "@/lib/format";
import { meta } from "@/lib/site";
type P = { params: Promise<{ code: string }> };
const get = async (p: P["params"]) => { const f = framework((await p).code); return f?.kind === "iso" ? f : undefined; };
const lines: Record<string, string> = { "iso-9001": "Deliver what you promised, every time", "iso-27001": "Protect information on purpose, not by luck", "iso-14001": "Know your impact and reduce it", "iso-45001": "Send everyone home safe", "iso-22301": "Keep going when something breaks", "iso-42001": "Run AI as something you control", "iso-20000-1": "Make IT service dependable", "iso-50001": "Use less energy and prove it", "iso-27701": "Handle personal data with care you can show" };
export async function generateMetadata({ params }: P): Promise<Metadata> { const f = await get(params); return f ? meta(f.name, f.summary.slice(0, 165), `/iso/${f.code}`) : {}; }
export default async function Page({ params }: P) {
  const f = await get(params); if (!f) notFound(); const sections = [...new Set(f.questions.map((q) => q.section))], read = articles().filter((a) => a.body.includes(f.shortName.replace("/IEC", "")) || a.title.includes(f.shortName)).slice(0, 3), tool = ["iso-9001", "iso-27001"].includes(f.code) ? `/assessments/${f.code}` : null;
  return <><PageHead crumbs={[{ href: "/iso", label: "ISO consultancy" }, { label: f.shortName }]} title={lines[f.code]} intro={f.summary}><LinkButton href={`/book?topic=${encodeURIComponent(f.shortName)}`}>Book a consultation</LinkButton>{tool && <LinkButton kind="secondary" href={tool}>Check your readiness</LinkButton>}</PageHead>
    <Band><div className="grid gap-10 lg:grid-cols-[1fr_1.7fr]"><div><h2>Where {f.shortName} stands</h2><p className="mt-3 text-muted">Last researched {fmtDate(f.verifiedOn)}.</p></div><dl className="border-t">{f.keyFacts.map((k) => <div key={k.label} className="grid gap-1 border-b py-4 sm:grid-cols-[12rem_1fr] sm:gap-6"><dt className="font-display font-medium">{k.label}</dt><dd className="text-muted">{k.value}</dd></div>)}</dl></div></Band>
    <Band tone="page"><div className="grid gap-12 lg:grid-cols-2"><div><h2>Who it suits</h2><p className="mt-4 text-lg">{f.who}</p></div><div><h2>What we look at</h2><p className="mb-4 mt-4 text-muted">Our gap analysis has {f.questions.length} questions in our own words, grouped like this:</p><ul className="grid gap-x-8 border-t sm:grid-cols-2">{sections.map((s) => <li key={s} className="border-b py-2.5">{s}</li>)}</ul></div></div></Band>
    <Band><h2 className="mb-8">How preparation goes</h2><ol className="grid gap-x-12 gap-y-7 sm:grid-cols-2">{f.stages.map((s) => <li key={s.title} className="reveal border-t-2 border-ink pt-3"><h3>{s.title.replace(/^\d+\.\s*/, "")}</h3><p className="mt-1 text-muted">{s.detail}</p></li>)}</ol></Band>
    <Band tone="page"><div className="grid gap-10 lg:grid-cols-2"><div className="grid content-start gap-5"><Note title="What we do not do">{f.disclaimer}</Note>{read.length > 0 && <div><h2 className="mb-3">Related reading</h2><ul>{read.map((a) => <li key={a.slug} className="py-1.5"><Link className="link" href={`/blog/${a.slug}`}>{a.title}</Link></li>)}</ul></div>}</div><div><h2 className="mb-3">Sources</h2><Sources items={f.sources} /></div></div></Band><Closing interest={f.shortName} second={tool ? { href: tool, label: "Check your readiness" } : undefined} /></>;
}
export const generateStaticParams = () => isoFrameworks().map((f) => ({ code: f.code }));
