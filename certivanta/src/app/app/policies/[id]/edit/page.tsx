import { notFound, redirect } from "next/navigation";
import { ActionForm, Input, Select, Tick } from "@/components/client";
import { Editor } from "@/components/editor";
import { Head, Note } from "@/components/ui";
import { peopleOptions } from "@/lib/app-data";
import { dbFor, requireOrg } from "@/lib/auth";
import { isId } from "@/lib/records";
import { managers } from "@/lib/roles";
import { savePolicy } from "../../actions";
export const metadata = { title: "Edit policy" };
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ note?: string }> }) {
  const { id } = await params, { note } = await searchParams, s = await requireOrg(managers); if (!isId(id)) notFound(); const d = await dbFor(s, async (q) => ({ p: (await q("select * from policies where id = $1 and archived_at is null", [id]))[0], people: await peopleOptions(q) })); if (!d.p) notFound(); if (!["draft", "in_review"].includes(d.p.status)) redirect(`/app/policies/${id}`);
  return <><Head crumbs={[{ href: "/app/policies", label: "Policies" }, { href: `/app/policies/${id}`, label: d.p.ref }, { label: "Edit" }]} title={`Edit ${d.p.title}`} />{note && <div className="mb-6"><Note tone="warn" title="Check this draft">{note.slice(0, 300)}</Note></div>}
    <ActionForm action={savePolicy.bind(null, id)} submit="Save draft"><input type="hidden" name="_seen" value={new Date(d.p.updated_at).getTime()} /><div className="grid gap-5 md:grid-cols-2"><Input name="title" label="Title" required defaultValue={d.p.title} /><Select name="owner_id" label="Owner" options={d.people} blank="Nobody yet" defaultValue={d.p.owner_id ?? ""} /><Input name="review_date" type="date" label="Next review" defaultValue={d.p.review_date ?? ""} /><Select name="category" label="Category" blank="None" options={["Security", "AI", "Data", "Continuity", "Quality", "People"].map((x) => ({ value: x, label: x }))} defaultValue={d.p.category ?? ""} /></div><Tick name="requires_ack" label="People must confirm they have read it" defaultChecked={d.p.requires_ack} /><Editor name="body" label="Policy text" initial={d.p.body} /></ActionForm></>;
}
