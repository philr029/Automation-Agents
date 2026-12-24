import { Band, Closing, PageHead } from "@/components/site";
import { More } from "@/components/ui";
import { industries } from "@/lib/services";
import { meta } from "@/lib/site";
export const generateMetadata = () => meta("Industries", "Where compliance work usually starts in professional services, manufacturing, logistics, construction, care, technology and charities.", "/industries");
export default function Page() { return <><PageHead crumbs={[{ label: "Industries" }]} title="Same rules, different Mondays" intro="The requirements are similar everywhere. What makes them difficult depends on the kind of work you do. Here is where we would usually begin." /><Band><ul className="border-t">{industries.map((i) => <li key={i.name} className="reveal grid gap-x-8 gap-y-3 border-b py-7 lg:grid-cols-[17rem_1fr_1fr]"><h2 className="!text-[1.45rem]">{i.name}</h2><div><p className="small">What makes it hard</p><p>{i.pressure}</p></div><div><p className="small">Where to start</p><p>{i.start}</p><p className="mt-2 flex flex-wrap gap-4">{i.links.map(([h, l]) => <More key={h} href={h}>{l}</More>)}</p></div></li>)}</ul></Band><Closing /></>; }
