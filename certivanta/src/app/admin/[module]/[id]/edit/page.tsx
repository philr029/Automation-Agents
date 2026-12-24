import { notFound } from "next/navigation";
import { RegisterForm } from "@/components/register";
import { Head } from "@/components/ui";
import { dbFor, requirePlatform } from "@/lib/auth";
import { moduleByKey } from "@/lib/modules";
import { getRecord } from "@/lib/records";
import { save } from "../../../actions";
export const metadata = { title: "Edit" };
export default async function Page({ params }: { params: Promise<{ module: string; id: string }> }) { const { module, id } = await params, m = moduleByKey("platform", module); if (!m) notFound(); const s = await requirePlatform(m.adminOnly), d = await dbFor(s, async (q) => ({ r: await getRecord(q, m, id), team: await q("select id as value, name as label from users where platform_role is not null order by name") })); if (!d.r || d.r.archived_at) notFound(); return <><Head crumbs={[{ href: `/admin/${module}`, label: m.title }, { href: `/admin/${module}/${id}`, label: d.r.ref }, { label: "Edit" }]} title={`Edit ${d.r[m.titleField]}`} /><RegisterForm m={m} r={d.r} people={d.team as never} action={save.bind(null, module, id)} /></>; }
