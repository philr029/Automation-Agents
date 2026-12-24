import type { Metadata } from "next";
import { Download, FileSpreadsheet, FileText, Sheet } from "lucide-react";
import { buttonVariants, Card, CardBody, PageHeader } from "@/components/ui";
import { REPORTS } from "@/lib/reports/build";
import { requireContext } from "@/lib/session";

export const metadata: Metadata = { title: "Reports" };

const FORMATS = [
  { format: "pdf", label: "PDF", icon: FileText },
  { format: "xlsx", label: "Excel", icon: FileSpreadsheet },
  { format: "csv", label: "CSV", icon: Sheet },
] as const;

export default async function ReportsPage() {
  const ctx = await requireContext();
  return (
    <>
      <PageHeader title="Reports" description="Download any report as a PDF, an Excel workbook or a CSV file. Reports are built when you ask for them and are not stored." />
      <div className="grid gap-4 md:grid-cols-2">
        {REPORTS.map((r) => (
          <Card key={r.key}>
            <CardBody className="flex h-full flex-col gap-4">
              <div className="flex-1">
                <h2 className="text-[17px] font-semibold tracking-tight">{r.title}</h2>
                <p className="mt-1 text-sm leading-relaxed text-ink-3">{r.description}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {FORMATS.map(({ format, label, icon: Icon }) => (
                  // A plain link, not next/link: the response is a file download.
                  <a key={format} href={`/api/reports/${r.key}?format=${format}`} download className={buttonVariants({ variant: format === "pdf" ? "primary" : "secondary" })} aria-label={`Download ${r.title} as ${label}`}>
                    <Icon aria-hidden />
                    {label}
                  </a>
                ))}
              </div>
            </CardBody>
          </Card>
        ))}
        <Card className="md:col-span-2">
          <CardBody className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[17px] font-semibold tracking-tight">Everything, as data</h2>
              <p className="mt-1 text-sm text-ink-3">A complete copy of every record you have entered, as a JSON file. Use it as your own backup or to move elsewhere.</p>
            </div>
            <a href="/api/export" download className={buttonVariants({ variant: "secondary" })}>
              <Download aria-hidden />
              Export all data
            </a>
          </CardBody>
        </Card>
      </div>
      {ctx.mode === "demo" ? <p className="mt-4 text-[13px] text-ink-3">Reports downloaded in demonstration mode are marked as demonstration data on every page.</p> : null}
    </>
  );
}
