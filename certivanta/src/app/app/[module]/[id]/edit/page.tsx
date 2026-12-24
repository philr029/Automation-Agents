import { notFound, redirect } from "next/navigation";
import { Input } from "@/components/client";
import { RegisterForm } from "@/components/register";
import { Head } from "@/components/ui";
import { orgQuestions, peopleOptions } from "@/lib/app-data";
import { dbFor, requireOrg } from "@/lib/auth";
import { moduleByKey } from "@/lib/modules";
import { getRecord } from "@/lib/records";
import { acceptedExtensions } from "@/lib/storage";
import { save } from "../../../actions";
export const metadata = { title: "Edit" };
export default async function Page({ params }: { params: Promise<{ module: string; id: string }> }) {
  const { module, id } = await params, m = moduleByKey("org", module); if (!m) notFound(); const s = await requireOrg(); if (!m.write.includes(s.org.role) || s.org.role === "employee") redirect("/app?denied=1");
  const { r, people, questions } = await dbFor(s, async (q) => ({ r: await getRecord(q, m, id), people: await peopleOptions(q), questions: m.fields.some((f) => f.type === "questions") ? await orgQuestions(q) : [] })); if (!r || r.archived_at) notFound(); if (module === "audits" && r.status === "closed") redirect(`/app/audits/${id}`);
  return <><Head crumbs={[{ href: `/app/${module}`, label: m.title }, { href: `/app/${module}/${id}`, label: r.ref }, { label: "Edit" }]} title={`Edit ${r[m.titleField]}`} /><RegisterForm m={m} r={r} people={people} questions={questions} action={save.bind(null, module, id)} extra={module === "evidence" && <Input name="file" type="file" label={r.file_id ? "Replace the file" : "File"} help="Up to 25 MB. PDF, Office, image, CSV or text." optional accept={acceptedExtensions} />} /></>;
}
