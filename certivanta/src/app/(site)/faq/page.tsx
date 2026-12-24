import { Closing, Faqs, PageHead } from "@/components/site";
import { JsonLd } from "@/components/ui";
import { faqs } from "@/lib/services";
import { meta, nonce } from "@/lib/site";
export const generateMetadata = () => meta("Frequently asked questions", "Straight answers about certification, pricing, data, training and working with Certivanta.", "/faq");
export default async function Page() { return <><PageHead crumbs={[{ label: "Questions" }]} title="Straight answers" /><div className="border-t bg-surface py-14"><div className="wrap grid gap-14">{faqs.map(([t, l]) => <section key={t} className="grid gap-6 lg:grid-cols-[1fr_2fr]"><h2 className="!text-[1.6rem]">{t}</h2><Faqs items={l} ld={false} /></section>)}</div></div><Closing /><JsonLd nonce={await nonce()} data={{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs.flatMap(([, l]) => l).map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }} /></>; }
