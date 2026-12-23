"use client";
import { useRouter } from "next/navigation";
import { useGet } from "@/lib/api";
import { num, plural, words } from "@/lib/format";
import { useParam } from "@/lib/params";
import { Bar, Button, Empty, Load, Page, Select, Status, Table } from "../ui";

type D = Record<string, any>;
const LEVELS = ["beginner", "intermediate", "advanced"];
export function Labs() {
  const router = useRouter(), q = useGet<{ items: D[] }>("/learn/labs"), [topic, setTopic] = useParam("topic"), [level, setLevel] = useParam("level"), [show, setShow] = useParam("show");
  return (
    <Page title="Labs" sub="Read the evidence, answer the tasks, get marked. Every lab is simulated: nothing runs commands, scans or connects to another system, and all names and addresses are invented.">
      <Load q={q} rows={10}>{({ items }) => {
        const topics = [...new Set(items.map((l) => l.topic as string))].sort(), rows = items.filter((l) => (!topic || l.topic === topic) && (!level || l.level === level) && (!show || (show === "passed" ? l.passed : show === "todo" ? !l.passed : true)));
        return <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Select aria-label="Topic" value={topic} onChange={(e) => setTopic(e.target.value || null)} blank="All topics" options={topics} className="w-40 max-sm:flex-1" />
            <Select aria-label="Level" value={level} onChange={(e) => setLevel(e.target.value || null)} blank="All levels" options={LEVELS} className="w-40 max-sm:flex-1" />
            <Select aria-label="Progress" value={show} onChange={(e) => setShow(e.target.value || null)} blank="Any progress" options={[{ value: "todo", label: "Not passed yet" }, { value: "passed", label: "Passed" }]} className="w-40 max-sm:w-full" />
            <p role="status" className="ml-auto text-label text-ink-3 max-sm:w-full">{items.filter((l) => l.passed).length} of {items.length} passed{rows.length !== items.length && ` · showing ${rows.length}`}</p>
          </div>
          <Table label="Labs" rows={rows} rowKey="slug" href={(l) => `/labs/${l.slug}`} empty={<Empty title="No labs match" action={<Button onClick={() => router.replace("/labs")}>Show all labs</Button>}>Try another topic, level or progress filter.</Empty>} cols={[
            { key: "title", label: "Lab", render: (l) => <span className="block py-0.5"><span className="text-[15px] font-semibold leading-5">{l.title}</span><span className="mt-0.5 block max-w-[68ch] text-label font-normal text-ink-2 max-sm:hidden">{l.summary}</span><span className="mt-0.5 block text-cap font-normal text-ink-3 md:hidden">{l.topic} · {words(l.level)} · {l.minutes} min</span></span> },
            { key: "topic", label: "Topic", hide: "md" }, { key: "level", label: "Level", hide: "md", render: (l) => words(l.level) }, { key: "minutes", label: "Time", hide: "lg", render: (l) => <span className="whitespace-nowrap">{l.minutes} min</span> }, { key: "xp", label: "XP", num: true, hide: "lg", render: (l) => num(l.xp) },
            { key: "best", label: "Best score", render: (l) => l.attempts ? <div className="w-28 sm:w-36"><p className="mb-1 flex justify-between gap-2 text-cap"><Status tone={l.passed ? "good" : "warn"}><span className="text-cap">{l.passed ? "Passed" : "Not passed"}</span></Status><span className="tabular-nums">{Math.round((l.best / l.max_score) * 100)}%</span></p><Bar label={`Best score for ${l.title}`} value={l.best} max={l.max_score} tone={l.passed ? "good" : "warn"} /><p className="mt-1 text-cap text-ink-3 max-sm:hidden">{plural(l.attempts, "attempt")}</p></div> : <span className="whitespace-nowrap text-label text-ink-3">Not tried</span> },
          ]} />
        </>; }}</Load>
    </Page>
  );
}
