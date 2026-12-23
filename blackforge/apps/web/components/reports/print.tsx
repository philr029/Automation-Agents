"use client";
import { Printer } from "lucide-react";
import { useEffect } from "react";
import { useGet } from "@/lib/api";
import { useParam } from "@/lib/params";
import { Button, LinkButton, Load, Notice } from "../ui";
import { previewPath, type Report } from "./data";
import { ReportView } from "./view";

/** Light on every screen, so what you see is what goes on paper. The surrounding shell is hidden when printing. */
export function PrintReport() {
  const [template] = useParam("template"), [subject] = useParam("subject"); const q = useGet<Report>(template ? previewPath(template, subject) : null, { refetchOnWindowFocus: false, staleTime: Infinity });
  const name = q.data ? [q.data.title, q.data.subtitle].filter(Boolean).join(" ") : null; useEffect(() => { if (!name) return; const t = document.title; document.title = name; return () => { document.title = t; }; }, [name]);
  return (
    <div data-theme="light" className="min-h-dvh bg-surface text-ink print:min-h-0"><style>{"nav[aria-label=Quick]{background:var(--bf-surface)}@page{margin:16mm}@media print{html,body{background:#fff!important}main{padding:0!important}a[href=\"#main\"]{display:none}}"}</style>
      <div className="mx-auto max-w-[900px] px-4 pb-20 pt-5 sm:px-8 print:max-w-none print:p-0">
        <div data-chrome className="mb-8 flex flex-wrap items-center gap-2 border-b border-line pb-4"><LinkButton kind="quiet" href={`/reports?${new URLSearchParams({ tab: "preview", ...(template && { template }), ...(subject && { subject }) })}`}>Back to preview</LinkButton><Button kind="primary" icon={Printer} className="ml-auto" disabled={!q.data} onClick={() => window.print()}>Print or save as PDF</Button></div>
        <h1 className="sr-only">Print report</h1>
        {template ? <Load q={q} rows={10}>{(r) => <ReportView r={r} />}</Load> : <Notice tone="warn" title="No report chosen">Open a preview first, then choose the print view.</Notice>}
      </div>
    </div>
  );
}
