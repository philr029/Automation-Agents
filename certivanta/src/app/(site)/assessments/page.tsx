import { Band, Closing, Index, PageHead } from "@/components/site";
import { freeTools } from "@/lib/services";
import { meta } from "@/lib/site";
export const generateMetadata = () => meta("Free assessments", "Ten free checks and calculators for Cyber Essentials, ISO, AI governance, training and cost. Results straight away, no email needed.", "/assessments");
export default function Page() { return <><PageHead crumbs={[{ label: "Free assessments" }]} title="Find out where you stand in five minutes" intro="You see the full result straight away. We only ask for an email address if you want a copy sent to you." /><Band>{(["Compliance", "AI", "People and cost"] as const).map((g, i) => <div key={g} className={i ? "mt-14" : ""}><h2 className="mb-5">{g}</h2><Index rows={freeTools.filter((t) => t.group === g).map((t) => ({ href: `/assessments/${t.slug}`, name: t.name, text: t.does, end: `${t.minutes} min` }))} /></div>)}</Band><Closing title="Would you rather just ask?" /></>; }
