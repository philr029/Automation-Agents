import { notFound, redirect } from "next/navigation";
import { Input } from "@/components/client";
import { RegisterForm } from "@/components/register";
import { Head } from "@/components/ui";
import { orgQuestions, peopleOptions } from "@/lib/app-data";
import { dbFor, requireOrg } from "@/lib/auth";
import { moduleByKey } from "@/lib/modules";
import { acceptedExtensions } from "@/lib/storage";
import { save } from "../../actions";
type P = { params: Promise<{ module: string }>; searchParams: Promise<Record<string, string>> };
export async function generateMetadata({ params }: P) { return { title: `Add ${moduleByKey("org", (await params).module)?.singular ?? ""}` }; }
export default async function Page({ params, searchParams }: P) {
  const { module } = await params, m = moduleByKey("org", module), p = await searchParams; if (!m) notFound(); const s = await requireOrg(); if (!m.write.includes(s.org.role)) redirect("/app?denied=1");
  const employee = s.org.role === "employee", { people, questions } = await dbFor(s, async (q) => ({ people: employee ? [] : await peopleOptions(q), questions: m.fields.some((f) => f.type === "questions") ? await orgQuestions(q) : [] }));
  const fields = employee ? m.fields.filter((f) => !f.group && f.name !== "regulator_assessed") : m.fields, preset = Object.fromEntries(m.fields.filter((f) => p[f.name]).map((f) => [f.name, f.type === "questions" ? [p[f.name]] : p[f.name]]));
  return <><Head crumbs={[{ href: `/app/${module}`, label: m.title }, { label: "New" }]} title={module === "incidents" ? "Report an incident" : `Add ${/^[aeiou]/i.test(m.singular) ? "an" : "a"} ${m.singular}`} intro={module === "incidents" ? "Tell us what you know now. You can leave gaps." : undefined} />
    <RegisterForm m={m} r={{ ...Object.fromEntries(m.fields.filter((f) => f.default !== undefined).map((f) => [f.name, f.default])), ...preset }} people={people} questions={questions} fields={fields} showOwner={!employee} action={save.bind(null, module, null)} extra={<>{module === "evidence" && <Input name="file" type="file" label="File" help="Up to 25 MB. PDF, Office, image, CSV or text." optional accept={acceptedExtensions} />}{module === "findings" && p.audit && <input type="hidden" name="audit_id" value={p.audit} />}</>} /></>;
}
