"use client";
import { useMemo, useRef, useState } from "react";
import { api, useGet, useRefresh } from "@/lib/api";
import { bytes, num, plural, words } from "@/lib/format";
import { Button, Dialog, Field, Notice, Select, Status, Toggle, useToast } from "../ui";
import { list, type Row } from "./fields";
import { LIMITS, TARGETS, batches, guess, locate, parseCsv, parseJson, prepare, type DateOrder, type Mapping, type Sheet } from "./parse";

export function ImportFindings({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const existing = useGet<{ items: Row[] }>(list(`/findings?engagement_id=${id}`)), refresh = useRefresh(), toast = useToast(), pick = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState(""), [sheet, setSheet] = useState<Sheet | null>(null), [map, setMap] = useState<Mapping>({}), [order, setOrder] = useState<DateOrder>("dmy"), [skip, setSkip] = useState(true);
  const [error, setError] = useState<string | null>(null), [saved, setSaved] = useState<number | null>(null);
  // Fixed when the dialog opens: refetching after a partial import would otherwise change the plan underneath the person.
  const titles = useMemo(() => new Set((existing.data?.items ?? []).map((f) => String(f.title).toLowerCase())), [existing.data]);
  const rows = useMemo(() => (sheet ? prepare(sheet, map, order, titles) : []), [sheet, map, order, titles]);
  const bad = rows.filter((r) => r.problems.length), repeat = rows.filter((r) => !r.problems.length && r.duplicate), ready = rows.filter((r) => !r.problems.length && !(skip && r.duplicate)), noted = ready.filter((r) => r.notes.length);
  async function read(f?: File) {
    if (!f) return; setError(null); setSheet(null); setFile(f.name);
    try {
      if (f.size > LIMITS.bytes) throw new Error(`Choose a file up to ${bytes(LIMITS.bytes)}.`);
      const text = await f.text(), s = /\.json$/i.test(f.name) || /^\s*[[{]/.test(text) ? parseJson(text) : parseCsv(text); setSheet(s); setMap(guess(s.columns));
    } catch (e) { setError((e as Error).message); } finally { if (pick.current) pick.current.value = ""; }
  }
  async function send() {
    setError(null); let done = 0; setSaved(0);
    for (const b of batches(ready)) {
      try { done += (await api<{ imported: number }>(`/engagements/${id}/findings/import`, { method: "POST", body: { items: b.map((r) => r.item) } })).imported; setSaved(done); }
      catch (e) { setSaved(null); setError(`${locate((e as Error).message, b).replace(/([^.!?])$/, "$1.")} ${done ? `${plural(done, "finding")} from earlier in the file ${done === 1 ? "was" : "were"} saved; nothing after that was. Importing again skips titles that already exist.` : "Nothing was imported."}`); if (done) void refresh("/findings", "/dashboard"); return; }
    }
    void refresh("/findings", "/dashboard"); toast(`${plural(done, "finding")} imported`); onClose();
  }
  const busy = saved !== null;
  return (
    <Dialog open wide onClose={() => !busy && onClose()} title="Import findings" description={`Into ${name}. The file is read in your browser; only the rows you import are sent.`}
      footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button>{sheet && <Button kind="primary" busy={busy} disabled={!ready.length || map.title === undefined || existing.isPending} onClick={() => void send()}>{busy ? `Imported ${num(saved)} of ${num(ready.length)}` : `Import ${plural(ready.length, "finding")}`}</Button>}</>}>
      <input ref={pick} type="file" hidden accept=".csv,.tsv,.txt,.json" aria-label="Findings file" onChange={(e) => void read(e.target.files?.[0])} />
      <div className="flex flex-wrap items-center gap-3"><Button kind={sheet ? "secondary" : "primary"} disabled={busy} onClick={() => pick.current?.click()}>{sheet ? "Choose another file" : "Choose a CSV or JSON file"}</Button><span className="min-w-0 text-label text-ink-2 [overflow-wrap:anywhere]">{file ? `${file}${sheet ? `: ${plural(sheet.rows.length, "row")}` : ""}` : `Up to ${bytes(LIMITS.bytes)} and ${num(LIMITS.rows)} rows. The first CSV row must hold column names.`}</span></div>
      {error && <Notice tone="crit">{error}</Notice>}
      {sheet && <>
        <h3 className="mt-6 text-head">Match the columns</h3><p className="text-cap text-ink-3">Check these before importing. Anything set to “Not in this file” is left blank.</p>
        <div className="mt-3 grid gap-x-4 gap-y-3 sm:grid-cols-3">{TARGETS.map((t) => <Field key={t.key} label={t.label} required={t.key === "title"}>{(p) => <Select {...p} disabled={busy} value={map[t.key] ?? ""} onChange={(e) => setMap({ ...map, [t.key]: e.target.value === "" ? undefined : Number(e.target.value) })} blank="Not in this file" options={sheet.columns.map((c, i) => ({ value: String(i), label: c }))} />}</Field>)}
          {(map.found_on !== undefined || map.due_on !== undefined) && <Field label="Read 03/04/2026 as" required>{(p) => <Select {...p} value={order} onChange={(e) => setOrder(e.target.value as DateOrder)} options={[{ value: "dmy", label: "3 April (day first)" }, { value: "mdy", label: "4 March (month first)" }]} />}</Field>}</div>
        <h3 className="mt-6 text-head">What will be imported</h3>
        <p className="mt-0.5 text-label text-ink-2" role="status">{map.title === undefined ? "Choose the column that holds the title." : `${plural(ready.length, "finding")} ready.${bad.length ? ` ${plural(bad.length, "row")} can’t be imported.` : ""}${noted.length ? ` ${plural(noted.length, "row")} will be adjusted, as shown.` : ""}`}</p>
        {repeat.length > 0 && <Toggle checked={skip} onChange={setSkip} disabled={busy} label="Skip titles that already exist" help={`${plural(repeat.length, "row")} ${repeat.length === 1 ? "has" : "have"} the same title as a finding in this engagement or an earlier row.`} />}
        <div className="mt-2 max-h-72 overflow-auto border-y border-line" tabIndex={0} role="region" aria-label="Import preview"><table className="w-full text-left text-label"><thead><tr>{["Row", "Finding", "Severity", "Result"].map((h) => <th key={h} scope="col" className="sticky top-0 bg-surface py-2 pr-4 text-cap font-medium text-ink-3">{h}</th>)}</tr></thead>
          <tbody>{[...bad, ...rows.filter((r) => !r.problems.length)].slice(0, 100).map((r) => { const out = r.problems.length ? r.problems.join(". ") : skip && r.duplicate ? "Skipped: same title" : null; return <tr key={r.row} className="border-t border-line align-top"><td className="py-2 pr-4 text-ink-3 tabular-nums">{r.row}</td><td className="min-w-40 py-2 pr-4 [overflow-wrap:anywhere]">{r.item.title ?? "–"}</td><td className="py-2 pr-4">{!r.problems.length && <Status value={r.item.severity} />}</td><td className="min-w-36 py-2 pr-2 text-ink-2">{r.problems.length ? <Status tone="crit">{out}</Status> : out ?? (r.notes.length ? r.notes.join(". ") : words("ready"))}</td></tr>; })}</tbody></table></div>
        {rows.length > 100 && <p className="mt-2 text-cap text-ink-3">Rows with problems come first. {num(rows.length - 100)} more rows are not shown.</p>}
      </>}
    </Dialog>
  );
}
