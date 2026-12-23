"use client";
import { Bookmark } from "lucide-react";
import Link from "next/link";
import { useGet } from "@/lib/api";
import { day, num, overdue, words } from "@/lib/format";
import { useCan } from "@/lib/me";
import { Button, Empty, LinkButton, Load, Select, Status, Table, Toggle } from "../ui";
import { SearchBox, SeverityMark, SOURCES, feedState, sourceName, useFeeds, useFilters, useSaveAdvisory, type Advisory } from "./shared";

const SIZE = 50, KEYS = ["q", "source", "severity", "vendor", "days", "exploited", "mine"];
export function Advisories() {
  const [p, set] = useFilters(), get = (k: string) => p.get(k) ?? "", page = Math.max(0, Math.floor(Number(get("page")) || 0)), can = useCan();
  const query = new URLSearchParams(); for (const k of KEYS) if (get(k)) query.set(k, k === "exploited" || k === "mine" ? "true" : get(k)); query.set("limit", String(SIZE)); query.set("offset", String(page * SIZE));
  const q = useGet<{ items: Advisory[]; total: number }>(`/intel/advisories?${query}`, { placeholderData: (x: any) => x }), feeds = useFeeds(), vendors = useGet<{ items: { vendor: string; n: number }[] }>("/intel/vendors"), save = useSaveAdvisory();
  const filter = (k: string, v: string | null) => set({ [k]: v, page: null }), filtered = KEYS.some(get);
  const advisoryFeeds = (feeds.data?.items ?? []).filter((f) => f.source !== "attack"), ever = advisoryFeeds.some((f) => f.last_success_at);
  const vendorOptions = (vendors.data?.items ?? []).map((v) => ({ value: v.vendor, label: `${v.vendor} (${num(v.n)})` })); if (get("vendor") && !vendorOptions.some((v) => v.value === get("vendor"))) vendorOptions.unshift({ value: get("vendor"), label: get("vendor") });
  return (
    <>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-[minmax(220px,2fr)_repeat(4,minmax(130px,1fr))]">
        <SearchBox label="Search title, CVE or vendor" value={get("q")} onChange={(v) => filter("q", v)} className="col-span-2 md:col-span-4 xl:col-span-1" />
        <Select aria-label="Source" blank="All sources" value={get("source")} onChange={(e) => filter("source", e.target.value)} options={Object.entries(SOURCES).filter(([k]) => k !== "attack").map(([value, label]) => ({ value, label }))} />
        <Select aria-label="Severity" blank="Any severity" value={get("severity")} onChange={(e) => filter("severity", e.target.value)} options={["critical", { value: "critical,high", label: "Critical or high" }, "high", "medium", "low"]} />
        <Select aria-label="Vendor" blank="Any vendor" value={get("vendor")} onChange={(e) => filter("vendor", e.target.value)} options={vendorOptions} />
        <Select aria-label="Published" blank="Any date" value={get("days")} onChange={(e) => filter("days", e.target.value)} options={[{ value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }, { value: "365", label: "Last year" }]} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-8 gap-y-1">
        <Toggle label="Known exploited" checked={!!get("exploited")} onChange={(v) => filter("exploited", v ? "1" : null)} />
        <Toggle label="Matches my software or watchlist" checked={!!get("mine")} onChange={(v) => filter("mine", v ? "1" : null)} />
        {filtered && <Button small kind="quiet" onClick={() => set(Object.fromEntries([...KEYS, "page"].map((k) => [k, null])))}>Clear filters</Button>}
      </div>
      {feeds.data && <ul aria-label="Source status" className="mb-1 mt-3 flex flex-wrap gap-x-6 gap-y-1 border-t border-line pt-3">{advisoryFeeds.map((f) => { const s = feedState(f); return <li key={f.source}><Status tone={s.tone}><span>{sourceName(f.source)}: <span className="text-ink-3">{s.text.charAt(0).toLowerCase() + s.text.slice(1)}</span></span></Status></li>; })}</ul>}
      <Load q={q} rows={9}>{(d) => <div aria-busy={q.isPlaceholderData} className={q.isPlaceholderData ? "opacity-60" : ""}>
        <Table label="Advisories" rows={d.items} href={(a) => `/intel/${a.id}`} cols={[
          { key: "title", label: "Advisory", render: (a) => <><span className="line-clamp-2 max-w-[68ch]">{a.title}</span><span className="mt-0.5 block font-normal text-cap text-ink-3"><span className="data">{a.external_id}</span> · {sourceName(a.source)}<span className="sm:hidden"> · {day(a.published_at)}</span></span>{(a.known_exploited || a.due_on) && <span className="mt-1 flex flex-wrap gap-x-3 font-normal sm:hidden">{a.known_exploited && <Status tone="crit">Known exploited</Status>}{a.due_on && <span className={overdue(a.due_on) ? "text-cap text-warn" : "text-cap text-ink-2"}>Due {day(a.due_on)}</span>}</span>}</> },
          { key: "severity", label: "Severity", render: (a) => <span className="flex flex-col items-start gap-0.5"><SeverityMark value={a.severity} />{a.cvss_score != null && <span className="text-cap text-ink-3">CVSS {Number(a.cvss_score).toFixed(1)}</span>}</span> },
          { key: "known_exploited", label: "Exploitation", hide: "sm", render: (a) => a.known_exploited ? <Status tone="crit">Known exploited</Status> : <span className="text-label text-ink-3">Not reported</span> },
          { key: "vendor", label: "Vendor", hide: "lg" }, { key: "published_at", label: "Published", hide: "sm", className: "whitespace-nowrap", render: (a) => day(a.published_at) },
          { key: "due_on", label: "Due (CISA)", hide: "md", className: "whitespace-nowrap", render: (a) => a.due_on ? <span className={overdue(a.due_on) ? "text-warn" : ""}>{day(a.due_on)}{overdue(a.due_on) && <span className="block text-cap">Date passed</span>}</span> : "–" },
          { key: "saved", label: "Review", hide: "md", render: (a) => a.saved_id ? <Status value={a.saved_status} /> : can ? <span className="relative z-10"><Button small kind="quiet" icon={Bookmark} aria-label={`Save ${a.external_id}`} busy={save.isPending && save.variables.advisory_id === a.id} onClick={() => save.mutate({ advisory_id: a.id })}>Save</Button></span> : "–" },
        ]} empty={filtered ? <Empty title="No advisories match these filters">{get("mine") ? <>Matching uses the names in your <Link className="text-cyan underline" href="/intel?tab=software">software</Link> and <Link className="text-cyan underline" href="/intel?tab=watchlist">watchlist</Link>. </> : null}Try removing a filter.</Empty>
          : ever ? <Empty title="No advisories stored">The enabled sources updated successfully but returned nothing to show.</Empty>
            : <Empty title="No advisories yet" action={<LinkButton kind="primary" href="/intel?tab=sources">Choose sources</LinkButton>}>BLACKFORGE has not downloaded anything. Turn on a public source to fetch its advisories.</Empty>} />
        {d.total > SIZE && <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 py-4"><p className="text-label text-ink-2">{num(page * SIZE + 1)} to {num(Math.min(d.total, (page + 1) * SIZE))} of {num(d.total)}</p><div className="flex gap-2"><Button small disabled={!page} onClick={() => set({ page: page > 1 ? String(page - 1) : null })}>Previous</Button><Button small disabled={(page + 1) * SIZE >= d.total} onClick={() => set({ page: String(page + 1) })}>Next</Button></div></nav>}
        {d.total > 0 && d.total <= SIZE && <p className="py-3 text-cap text-ink-3">{num(d.total)} {d.total === 1 ? "advisory" : "advisories"}{get("severity") ? `, severity ${words(get("severity")).toLowerCase().replace(",", " or ")}` : ""}</p>}
      </div>}</Load>
    </>
  );
}
