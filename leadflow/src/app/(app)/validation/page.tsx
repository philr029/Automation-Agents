import { getDb } from "@/db/client";
import { EnquiryTable, FilterBar } from "@/components/enquiries";
import { deleteValidationRule, saveValidationRule } from "@/app/platform-actions";
import { Badge, Card, Field, Notice, PageHeader, Pager, Stat } from "@/components/ui";
import { ORIGINAL_SOURCES } from "@/domain/types";
import { VALIDATION_CHECKS, VALIDATION_FIELDS, type ValidationRule } from "@/engine/validationRules";
import { getSettings } from "@/lib/store";
import { scopeFor } from "@/lib/scope";
import { can, requireUser } from "@/lib/session";
import { PAGE_SIZE, dashboard, listEnquiries, parseFilters } from "@/lib/queries";

export const metadata = { title: "Validation Centre" };
const VIEWS: Record<string, { label: string; status?: string[]; flag?: string }> = {
  all: { label: "All validation issues", status: ["incomplete_information", "incorrect_field_mapping", "incorrect_assignment", "unassigned_lead"] },
  incomplete: { label: "Incomplete information", status: ["incomplete_information"] },
  mapping: { label: "Incorrect field mapping", status: ["incorrect_field_mapping"] },
  assignment: { label: "Assignment problems", status: ["incorrect_assignment", "unassigned_lead"] },
  email: { label: "Invalid email", flag: "invalid_email" },
  phone: { label: "Invalid telephone", flag: "invalid_phone" },
  extraction: { label: "Low extraction confidence", flag: "low_extraction_confidence" },
  mail_failed: { label: "Website mail failed", flag: "mail_failed" },
  rules: { label: "Custom rules failed", flag: "validation_rule_failed" },
};

function RuleForm({ r, departments }: { r?: ValidationRule; departments: string[] }) {
  return (
    <form action={saveValidationRule} className="grid gap-3 md:grid-cols-3">
      <Field label="Identifier" hint={r ? undefined : "Lowercase, e.g. no-test-emails"}><input className="input" name="id" defaultValue={r?.id} readOnly={!!r} required pattern="[a-z0-9\-]{1,40}" /></Field>
      <Field label="Name"><input className="input" name="name" defaultValue={r?.name} required maxLength={80} /></Field>
      <Field label="Severity"><select className="input" name="severity" defaultValue={r?.severity ?? "warning"}><option value="info">Note (shown, never flagged)</option><option value="warning">Warning</option><option value="error">Error</option></select></Field>
      <Field label="Field"><select className="input" name="field" defaultValue={r?.field ?? "email"}>{Object.entries(VALIDATION_FIELDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Check"><select className="input" name="check" defaultValue={r?.check ?? "required"}>{Object.entries(VALIDATION_CHECKS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <Field label="Pattern, length or domains" hint="Not needed for “must be present”. Patterns are regular expressions, up to 200 characters."><input className="input font-mono" name="value" defaultValue={r?.value} maxLength={300} /></Field>
      <div className="md:col-span-3"><Field label="What to tell the reviewer"><input className="input" name="message" defaultValue={r?.message} required maxLength={200} placeholder="e.g. Commercial enquiries need a company name" /></Field></div>
      <div className="md:col-span-3"><Field label="Recommended action (optional)"><input className="input" name="action" defaultValue={r?.action} maxLength={200} placeholder="e.g. Ask the customer for their company name before creating the lead" /></Field></div>
      <Field label="Only department"><select className="input" name="department" defaultValue={r?.department ?? ""}><option value="">Any</option>{departments.map((d) => <option key={d}>{d}</option>)}</select></Field>
      <Field label="Only source"><select className="input" name="originalSource" defaultValue={r?.originalSource ?? ""}><option value="">Any</option>{Object.entries(ORIGINAL_SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
      <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={r?.enabled ?? true} /> Enabled</label>
      <div><button className="btn btn-primary">{r ? "Save rule" : "Add rule"}</button></div>
    </form>
  );
}

export default async function Validation({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const user = await requireUser("view"), sp = await searchParams, db = await getDb(), scope = await scopeFor(db, user), f = { ...parseFilters(sp, { days: 30 }), scope };
  const view = sp.view in VIEWS ? sp.view : "all", v = VIEWS[view];
  const counts = Object.fromEntries(await Promise.all(Object.entries(VIEWS).map(async ([k, x]) => [k, (await listEnquiries(db, { ...f, status: x.status, flag: x.flag, unresolved: true, page: 1 }, 1)).total] as const)));
  const { rows, total } = await listEnquiries(db, { ...f, status: v.status, flag: v.flag, unresolved: true });
  const { departments } = await dashboard(db, { from: new Date(), scope });
  const st = await getSettings(db), edit = can(user, "automation"), allDepartments = st.departments.map((d) => d.name);
  return (
    <>
      <PageHeader title="Validation Centre" description="Enquiries whose details are incomplete, invalid, mapped to the wrong Dynamics fields or assigned to the wrong owner." />
      <Notice text={sp.notice} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {Object.entries(VIEWS).map(([k, x]) => <Stat key={k} label={x.label} value={counts[k]} tone={k === view ? "ok" : counts[k] ? "warn" : undefined} href={`/validation?view=${k}&days=${f.days}`} />)}
      </div>
      <FilterBar f={f} departments={departments} statuses={false} extra={<input type="hidden" name="view" value={view} />} />
      <h2 className="mb-2 text-sm font-semibold">{v.label} ({total})</h2>
      <EnquiryTable rows={rows} showAction />
      <Pager page={f.page ?? 1} total={total} size={PAGE_SIZE} params={{ view, days: String(f.days), source: f.source, department: f.department, q: f.q }} />

      <h2 id="rules" className="mt-8 mb-2 text-sm font-semibold">Custom validation rules ({st.validation.rules.length})</h2>
      <p className="mb-2 text-sm text-slate-600">Checks added by administrators, run on every enquiry alongside the built-in email and telephone checks. A failing rule adds a finding and a flag for reviewers; it never changes an enquiry’s status, and nothing is written to Dynamics.</p>
      <div className="space-y-3">
        {st.validation.rules.map((r) => (
          <div key={r.id} className="card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="min-w-0"><span className="font-medium">{r.name}</span> <span className="text-slate-500">· {VALIDATION_FIELDS[r.field]} {VALIDATION_CHECKS[r.check]}{r.value ? <> <span className="break-all font-mono text-xs">{r.value}</span></> : null}</span><div className="text-xs text-slate-500">{r.message}</div></div>
              <div className="flex flex-wrap gap-1.5">{[r.department, r.originalSource && ORIGINAL_SOURCES[r.originalSource as keyof typeof ORIGINAL_SOURCES]].filter(Boolean).map((c) => <Badge key={c}>{c}</Badge>)}<Badge tone={r.severity === "error" ? "bad" : r.severity === "warning" ? "warn" : "info"}>{r.severity}</Badge><Badge tone={r.enabled ? "ok" : "muted"}>{r.enabled ? "Enabled" : "Disabled"}</Badge></div>
            </div>
            {edit && <details className="mt-2"><summary className="link cursor-pointer text-sm">Edit</summary><div className="mt-3"><RuleForm r={r} departments={allDepartments} />
              <form action={deleteValidationRule} className="mt-2"><input type="hidden" name="id" value={r.id} /><button className="btn btn-sm btn-danger">Remove rule</button></form></div></details>}
          </div>))}
        {!st.validation.rules.length && <p className="card p-4 text-sm text-slate-600">No custom rules yet. The built-in checks (email format, telephone format, missing contact details) always run.</p>}
      </div>
      {edit && <Card title="New validation rule" className="mt-4"><RuleForm departments={allDepartments} /></Card>}
    </>
  );
}
