import { ActionForm, Area, Input, Select } from "@/components/client";
import { Head, LinkButton, Panel } from "@/components/ui";
import { requirePlatform } from "@/lib/auth";
import { asService } from "@/lib/db";
import { fmtDateTime } from "@/lib/format";
import { saveIncident } from "../actions";
export const metadata = { title: "Service status" };
const op = (...a: string[]) => a.map((v) => ({ value: v, label: v[0]!.toUpperCase() + v.slice(1) }));
const Form = ({ x }: { x?: Record<string, any> }) => <ActionForm action={saveIncident.bind(null, x?.id ?? null)} submit={x ? "Publish update" : "Publish incident"} className="grid max-w-2xl gap-4"><Input name="title" label="What is happening" required defaultValue={x?.title} /><div className="grid gap-4 sm:grid-cols-3"><Select name="component" label="Service" options={op("website", "workspace", "training", "reports", "email", "integrations")} defaultValue={x?.component} /><Select name="impact" label="Impact" options={op("minor", "major", "maintenance")} defaultValue={x?.impact} /><Select name="status" label="Status" options={op("investigating", "identified", "monitoring", "resolved")} defaultValue={x?.status} /></div><Area name="body" label="Update for customers" required defaultValue={x?.body} /></ActionForm>;
export default async function Page() { await requirePlatform(); const rows = await asService((q) => q("select * from service_incidents order by started_at desc limit 30")); return <><Head title="Service status" intro="What you publish here appears on the public status page straight away." actions={<LinkButton kind="secondary" href="/status">Open the status page</LinkButton>} /><div className="grid gap-6"><Panel title="New incident"><Form /></Panel>{rows.map((x) => <Panel key={x.id} title={x.title}><p className="small mb-3">Started {fmtDateTime(x.started_at)}{x.resolved_at && `, resolved ${fmtDateTime(x.resolved_at)}`}</p><Form x={x} /></Panel>)}</div></>; }
