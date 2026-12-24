import { notFound } from "next/navigation";
import { RegisterForm } from "@/components/register";
import { Head } from "@/components/ui";
import { dbFor, requirePlatform } from "@/lib/auth";
import { moduleByKey } from "@/lib/modules";
import { save } from "../../actions";
export const metadata = { title: "Add" };
export default async function Page({ params, searchParams }: { params: Promise<{ module: string }>; searchParams: Promise<Record<string, string>> }) { const { module } = await params, m = moduleByKey("platform", module), p = await searchParams; if (!m) notFound(); const s = await requirePlatform(m.adminOnly), team = await dbFor(s, (q) => q("select id as value, name as label from users where platform_role is not null order by name")); return <><Head crumbs={[{ href: `/admin/${module}`, label: m.title }, { label: "New" }]} title={`Add ${m.singular}`} /><RegisterForm m={m} r={Object.fromEntries(m.fields.map((f) => [f.name, p[f.name] ?? f.default]))} people={team as never} action={save.bind(null, module, null)} /></>; }
