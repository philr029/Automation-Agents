import { ActionForm, Area, Input, Select } from "@/components/client";
import { Head, Note, Panel } from "@/components/ui";
import { providerName } from "@/lib/assistant";
import { requireOrg } from "@/lib/auth";
import { policyTemplates } from "@/lib/content";
import { managers } from "@/lib/roles";
import { createPolicy } from "../actions";
export const metadata = { title: "Add policy" };
export default async function Page({ searchParams }: { searchParams: Promise<{ template?: string }> }) { await requireOrg(managers); const p = await searchParams;
  return <><Head title="Add policy" crumbs={[{ href: "/app/policies", label: "Policies" }, { label: "New" }]} /><div className="grid max-w-3xl gap-6">
    <Panel title="Start from a template"><ActionForm action={createPolicy} submit="Use this template"><input type="hidden" name="how" value="template" /><Select name="template" label="Template" blank="Choose one" defaultValue={p.template ?? ""} options={[...policyTemplates()].sort((a, b) => a.title.localeCompare(b.title)).map((t) => ({ value: t.slug, label: t.title }))} required /></ActionForm></Panel>
    <Panel title="Draft from your notes"><div className="mb-5"><Note title={`Provider: ${providerName()}`}>Whatever writes the first draft, a named person must read and approve it before anyone else sees it.</Note></div><ActionForm action={createPolicy} submit="Draft it"><input type="hidden" name="how" value="draft" /><Input name="title" label="Title" required /><Area name="notes" label="What should it say?" help="Do not include personal data or passwords." optional /></ActionForm></Panel>
    <Panel title="Start blank"><ActionForm action={createPolicy} submit="Create" kind="secondary"><input type="hidden" name="how" value="blank" /><Input name="title" label="Title" required /></ActionForm></Panel></div></>; }
