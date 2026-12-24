import { PageHead } from "@/components/site";
import { BookForm } from "@/components/site-forms";
import { Note } from "@/components/ui";
import { bookingSlots } from "@/lib/booking";
import { isoFrameworks } from "@/lib/content";
import { siteServices } from "@/lib/services";
import { meta } from "@/lib/site";
export const generateMetadata = () => meta("Book a consultation", "Choose a time for a free 30-minute call about compliance, security, AI or training.", "/book");
export default async function Page({ searchParams }: { searchParams: Promise<{ topic?: string }> }) { const topic = (await searchParams).topic?.slice(0, 160), s = await bookingSlots(), base = ["Not sure yet", ...siteServices.map((x) => x.interest), "ISO consultancy", ...isoFrameworks().map((f) => f.shortName), "Training", "Software", "Support"], topics = topic && !base.includes(topic) ? [topic, ...base] : base; return <><PageHead crumbs={[{ label: "Book a consultation" }]} title="Thirty minutes, no charge" intro="Tell us what you have been asked for. You will leave with a clear next step, even if it does not involve us." /><div className="border-t bg-surface py-14"><div className="wrap grid gap-14 lg:grid-cols-[1.6fr_1fr]">{s.slots.length ? <BookForm slots={s.slots} minutes={s.minutes} topics={topics} topic={topic} /> : <Note title="No times are free at the moment">Please use the contact form and we will find a time.</Note>}<aside><h2 className="!text-xl">Useful to have ready</h2><ul className="mt-3 border-t">{["Roughly how many people and devices you have", "Any deadline, tender or client request", "What you have already done", "Who else needs to agree"].map((x) => <li key={x} className="border-b py-3">{x}</li>)}</ul></aside></div></div></>; }
