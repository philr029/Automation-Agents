import { notFound } from "next/navigation";
import { RegisterList } from "@/components/register";
import { Head, LinkButton } from "@/components/ui";
import { dbFor, requirePlatform } from "@/lib/auth";
import { moduleByKey } from "@/lib/modules";
import { listRecords } from "@/lib/records";
type P = { params: Promise<{ module: string }>; searchParams: Promise<Record<string, string>> };
export async function generateMetadata({ params }: P) { return { title: moduleByKey("platform", (await params).module)?.title }; }
export default async function Page({ params, searchParams }: P) { const { module } = await params, m = moduleByKey("platform", module); if (!m) notFound(); const p = await searchParams, s = await requirePlatform(m.adminOnly), list = await dbFor(s, (q) => listRecords(q, m, { q: p.q, page: Number(p.page) || 1, archived: !!p.archived, filters: p })); return <><Head title={m.title} intro={m.intro} actions={<LinkButton href={`/admin/${module}/new`}>Add {m.singular}</LinkButton>} /><RegisterList m={m} base={`/admin/${module}`} api={`/api/export/${module}?scope=platform`} {...list} params={p} canWrite /></>; }
