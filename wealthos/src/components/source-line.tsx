import { ExternalLink, ShieldAlert, ShieldCheck } from "lucide-react";
import { formatDate } from "@/lib/dates";
import type { Sourced } from "@/lib/uk/tax-years";

const METHOD = {
  page: { label: "Checked against the source page", ok: true },
  search: { label: "Confirmed by search only: check the source", ok: false },
  unverified: { label: "Not verified: check the source", ok: false },
} as const;

/** Shows where a tax figure came from, how it was checked and when. */
export function SourceLine({ items }: { items: Sourced<unknown>[] }) {
  const seen = new Set<string>();
  const unique = items.filter((i) => !seen.has(i.source + i.method) && seen.add(i.source + i.method));
  return (
    <ul className="space-y-1 text-xs text-ink-3">
      {unique.map((s) => {
        const m = METHOD[s.method];
        const Icon = m.ok ? ShieldCheck : ShieldAlert;
        return (
          <li key={s.source + s.method} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className={m.ok ? "inline-flex items-center gap-1 text-positive" : "inline-flex items-center gap-1 text-warning"}>
              <Icon className="size-3.5" aria-hidden />
              {m.label}
            </span>
            <span>{formatDate(s.verifiedOn)}</span>
            <a href={s.source} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-accent underline-offset-2 hover:underline">
              GOV.UK source
              <ExternalLink className="size-3" aria-hidden />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
            {s.note ? <span className="basis-full">{s.note}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
