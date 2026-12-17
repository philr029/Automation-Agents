"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { importHoldingsCsv, importTransactionsCsv, type ActionResult } from "@/app/actions";
import { Button, Label, Select } from "@/components/ui";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";

const HELP = {
  transactions: {
    columns: "date, description, amount",
    optional: "category, type",
    example: "date,description,amount,category\n03/12/2026,Supermarket,-42.10,Groceries\n28/11/2026,Salary,2460.00,Salary",
    note: "Spending is a negative amount. Dates can be DD/MM/YYYY or YYYY-MM-DD. Categories are matched by name.",
  },
  holdings: {
    columns: "name, units, price, book_cost",
    optional: "symbol, kind, asset_class, ocf_pct, region, sector, price_date",
    example: "name,symbol,units,price,book_cost,ocf_pct\nGlobal All-World ETF,EXAMPLE,120,104.20,10950,0.22",
    note: "Export a holdings file from your provider, rename the headers to match, and upload it here. Nothing connects to your provider.",
  },
} as const;

/** Upload a CSV exported from a bank or investment provider. The file is parsed and validated on the server. */
export function CsvImport({ kind, accounts }: { kind: keyof typeof HELP; accounts: { value: string; label: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [account, setAccount] = React.useState(kind === "holdings" ? (accounts[0]?.value ?? "") : "");
  const [file, setFile] = React.useState<File | null>(null);
  const [result, setResult] = React.useState<ActionResult | null>(null);
  const [pending, start] = React.useTransition();
  const help = HELP[kind];
  const id = React.useId();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return setResult({ ok: false, error: "Choose a CSV file first." });
    start(async () => {
      const text = await file.text();
      const res = kind === "holdings" ? await importHoldingsCsv(text, account) : await importTransactionsCsv(text, account || null);
      setResult(res);
      if (res.ok) router.refresh();
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setResult(null);
          setFile(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary">
          <Upload />
          Import CSV
        </Button>
      </DialogTrigger>
      <DialogContent title={`Import ${kind} from CSV`} description={help.note}>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <Label htmlFor={`${id}-acc`}>{kind === "holdings" ? "Import into account" : "Account (optional)"}</Label>
            <Select id={`${id}-acc`} value={account} onChange={(e) => setAccount(e.target.value)}>
              {kind === "transactions" ? <option value="">None</option> : null}
              {accounts.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor={`${id}-file`}>CSV file</Label>
            <input
              id={`${id}-file`}
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block w-full text-sm text-ink-2 file:mr-3 file:h-9 file:rounded-full file:border file:border-line file:bg-surface-2 file:px-4 file:text-sm file:font-medium file:text-ink"
            />
          </div>
          <div className="rounded-xl bg-surface-2 p-3 text-[13px] leading-relaxed text-ink-2">
            <p>
              Required columns: <strong className="font-medium text-ink">{help.columns}</strong>. Optional: {help.optional}.
            </p>
            <pre className="mt-2 overflow-x-auto font-mono text-[12px] text-ink-3">{help.example}</pre>
          </div>
          {result ? (
            <p role={result.ok ? "status" : "alert"} className={result.ok ? "rounded-xl bg-positive-soft px-3 py-2 text-sm text-positive" : "rounded-xl bg-negative-soft px-3 py-2 text-sm text-negative"}>
              {result.ok ? result.message : result.error}
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? "Importing…" : "Import"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
