import { notFound } from "next/navigation";
import { Heatmap } from "@/components/charts-static";
import { RegisterList } from "@/components/register";
import { Head, LinkButton, Panel } from "@/components/ui";
import { dbFor, requireOrg } from "@/lib/auth";
import { moduleByKey } from "@/lib/modules";
import { listRecords } from "@/lib/records";
type P = { params: Promise<{ module: string }>; searchParams: Promise<Record<string, string>> };
export async function generateMetadata({ params }: P) { return { title: moduleByKey("org", (await params).module)?.title }; }
export default async function Page({ params, searchParams }: P) {
  const { module } = await params, m = moduleByKey("org", module); if (!m) notFound(); const p = await searchParams, s = await requireOrg(module === "incidents" ? undefined : ["org_admin", "compliance_manager", "internal_auditor", "department_manager", "reviewer", "consultant"]);
  const { list, risks } = await dbFor(s, async (q) => ({ list: await listRecords(q, m, { q: p.q, page: Number(p.page) || 1, archived: !!p.archived, filters: p }), risks: module === "risks" && !p.archived ? await q("select residual_likelihood as l, residual_impact as i from risks where archived_at is null and status <> 'closed'") : [] })), can = m.write.includes(s.org.role);
  const more: Record<string, [string, string][]> = { audits: [["/app/findings", "Findings"], ["/app/management-reviews", "Management reviews"]], controls: [["/app/mapping", "Shared requirements"], ["/app/objectives", "Objectives"]], findings: [["/app/audits", "Audits"]], people: [["/app/training", "Training"]] };
  return <><Head title={m.title} intro={m.intro} actions={<>{more[module]?.map(([h, l]) => <LinkButton key={h} kind="secondary" href={h}>{l}</LinkButton>)}{can && <LinkButton href={`/app/${module}/new`}>{module === "incidents" ? "Report an incident" : `Add ${m.singular}`}</LinkButton>}</>} />
    {risks.length > 0 && <Panel title="Where your risks sit after controls" className="mb-6"><Heatmap points={risks as { l: number; i: number }[]} escalation={s.org.escalation} /></Panel>}
    <RegisterList m={m} base={`/app/${module}`} api={`/api/export/${module}`} {...list} params={p} canWrite={can} /></>;
}
