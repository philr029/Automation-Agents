import "server-only";
import { latestAssessments, loadAssessment } from "../assessments";
import type { Query } from "../db";
import { addDays, fmtDate, today } from "../format";
import { nextId } from "../ids";
import { cap } from "../modules";
import { UserError } from "../records";
import { answerLabels } from "../scoring";

export type Block =
  | { type: "p"; text: string } | { type: "list"; items: string[] } | { type: "callout"; title: string; text: string; tone: "good" | "warn" | "bad" | "info" }
  | { type: "table"; head: string[]; rows: string[][]; widths?: number[] } | { type: "bars"; items: { label: string; value: number; note?: string }[] }
  | { type: "metrics"; items: { label: string; value: string }[] } | { type: "heatmap"; counts: number[][] };
export type ReportDoc = { type: ReportType; title: string; client: string; colour: string; date: string; demo: boolean; sections: { heading: string; blocks: Block[] }[] };
export const reportTypes = {
  "executive-summary": "Executive summary", "cyber-essentials": "Cyber Essentials readiness", "cyber-essentials-plus": "Cyber Essentials Plus preparation", "iso-gap": "ISO gap analysis", "ai-maturity": "AI maturity", "ai-governance": "AI governance",
  "risk-register": "Risk register", "internal-audit": "Internal audit", "corrective-action": "Corrective actions", training: "Training", monthly: "Monthly compliance", board: "Board report", roadmap: "30, 60 and 90 day roadmap",
} as const;
export type ReportType = keyof typeof reportTypes;
export const needsAssessment: ReportType[] = ["cyber-essentials", "cyber-essentials-plus", "iso-gap", "ai-maturity", "ai-governance"];
type Loaded = NonNullable<Awaited<ReturnType<typeof loadAssessment>>>;

const p = (text: string): Block => ({ type: "p", text });
const none = "None recorded.";
const listOr = (items: string[], empty: string): Block => (items.length ? { type: "list", items } : p(empty));
const table = (head: string[], rows: string[][], widths?: number[]): Block => (rows.length ? { type: "table", head, rows, widths } : p(none));

const methodology: Block[] = [
  p("Each question carries a weight from 1 to 5. In place earns the full weight, partly in place earns half, and not in place, not sure and unanswered earn nothing. Not applicable questions are left out. Scores round down."),
  p("Some requirements are mandatory. If any mandatory requirement is not fully in place it is shown as a blocker, and the overall status is not ready, however high the score is."),
  p("Confidence shows how much of the answer is proven: verified by a reviewer counts in full, current linked evidence counts for 60%, and an unsupported answer counts for nothing."),
];
const limits = (fw?: string): Block[] => [
  p(`This is an advisory readiness report based on information supplied by the organisation${fw ? ` for ${fw}` : ""} on the date shown. It is not a certificate, an accredited audit or legal advice. Only an accredited or licensed certification body can make a certification decision.`),
  p("The work did not include intrusive testing, and answers without evidence have not been independently confirmed. Conditions may have changed since the date of this report."),
];
function assessmentSections(l: Loaded): ReportDoc["sections"] {
  const r = l.result, qs = new Map(l.framework.questions.map((q) => [q.id, q]));
  return [
    { heading: "Executive summary", blocks: [
      { type: "callout", title: r.headline, tone: r.blockers.length ? "bad" : r.ready ? "good" : "warn", text: r.blockers.length ? `The average is ${r.score}%, but ${r.blockers.length} mandatory ${r.blockers.length === 1 ? "requirement is" : "requirements are"} not in place. Fix these first.` : r.ready ? "Every mandatory requirement is reported as in place. Check the evidence before booking an external assessment." : `No blockers so far. ${r.counts.open} questions are still to be answered.` },
      { type: "metrics", items: [{ label: "Readiness", value: `${r.score}%` }, { label: "Blockers", value: String(r.blockers.length) }, { label: "Completeness", value: `${r.completeness}%` }, { label: "Confidence", value: `${r.confidence}%` }] },
      p(`Readiness band: ${r.band}. Assessment ${l.assessment.ref}, status: ${cap(l.assessment.status)}.`)] },
    { heading: "Scope", blocks: [p(l.assessment.scope || "No scope statement has been recorded. Agree one before relying on this report."), p(`Framework: ${l.framework.name}, version ${l.framework.version}. Requirements last researched on ${fmtDate(l.framework.verifiedOn)}.`)] },
    { heading: "Results by section", blocks: [{ type: "bars", items: r.sections.filter((s) => s.score !== null).map((s) => ({ label: s.name, value: s.score!, note: s.blockers ? `${s.blockers} ${s.blockers === 1 ? "blocker" : "blockers"}` : undefined })) }] },
    { heading: "Blockers", blocks: [table(["Reference", "Requirement", "Answer", "What to do"], r.blockers.map((b) => [b.reference, b.text, answerLabels[b.answer], b.title]), [18, 40, 14, 28])] },
    { heading: "Findings", blocks: [table(["ID", "Section", "Question", "Answer", "Note"], l.framework.questions.filter((q) => ["no", "partial", "unknown"].includes(l.rows[q.id]?.answer ?? "") && r.segments.some((s) => s.id === q.id)).map((q) => [q.id, q.section, q.text, answerLabels[l.rows[q.id]!.answer!], l.rows[q.id]!.assessor_comment || l.rows[q.id]!.note || ""]), [13, 17, 36, 13, 21])] },
    { heading: "Recommendations", blocks: [table(["Priority", "Action", "Detail", "Effort"], r.recommendations.slice(0, 25).map((x) => [x.blocker ? "Blocker" : cap(x.priority), x.title, x.detail, `${x.effortDays} ${x.effortDays === 1 ? "day" : "days"}`]), [11, 27, 50, 12])] },
    { heading: "Evidence references", blocks: [table(["Ref", "Evidence", "Supports", "Expires"], l.evidence.map((e) => [e.ref, e.title, e.question_ids.filter((x) => qs.has(x)).join(", "), fmtDate(e.expires_on)]), [10, 40, 34, 16])] },
  ];
}
const actionRows = (a: any[]) => a.map((x) => [x.ref, x.title, x.owner ?? "Unassigned", cap(x.priority), fmtDate(x.due_date) || "Not set", cap(x.status)]);
const actionHead = ["Ref", "Action", "Owner", "Priority", "Due", "Status"], actionWidths = [9, 37, 17, 11, 14, 12];

export async function buildReport(q: Query, orgId: string, type: ReportType, opts: { assessmentId?: string; auditId?: string } = {}): Promise<ReportDoc> {
  const [org] = await q("select name, brand_colour, is_demo from organisations where id = $1", [orgId]);
  if (!org) throw new UserError("Organisation not found.");
  const t = today();
  const doc = (title: string, sections: ReportDoc["sections"]): ReportDoc => ({ type, title, client: org.name, colour: org.brand_colour, date: t, demo: org.is_demo, sections });
  const actions = (where = "", args: unknown[] = []) => q(`select a.*, p.name as owner from actions a left join people p on p.id = a.owner_id where a.org_id = $1 and a.archived_at is null ${where} order by a.due_date nulls last`, [orgId, ...args]);
  const openActions = () => actions("and a.status not in ('done','verified')");
  const risks = () => q("select r.*, p.name as owner from risks r left join people p on p.id = r.owner_id where r.org_id = $1 and r.archived_at is null and r.status <> 'closed' order by residual_score desc, inherent_score desc, ref", [orgId]);
  const riskRow = (r: any) => [r.ref, r.title, String(r.inherent_score), String(r.residual_score), cap(r.treatment === "mitigate" ? "reduce" : r.treatment), r.owner ?? "Unassigned", fmtDate(r.review_date)];
  const riskHead = ["Ref", "Risk", "Before", "After", "Treatment", "Owner", "Review"], riskWidths = [8, 36, 8, 8, 12, 15, 13];

  if (needsAssessment.includes(type)) {
    const match: Record<string, (c: { code: string; kind: string }) => boolean> = { "cyber-essentials": (f) => f.code === "cyber-essentials", "cyber-essentials-plus": (f) => f.code === "cyber-essentials-plus", "iso-gap": (f) => f.kind === "iso", "ai-maturity": (f) => f.code === "ai-maturity", "ai-governance": (f) => f.kind === "ai" && f.code !== "ai-maturity" };
    const l = opts.assessmentId ? await loadAssessment(q, opts.assessmentId) : (await latestAssessments(q, orgId)).find((x) => match[type]!(x.framework));
    if (!l || l.assessment.org_id !== orgId || !match[type]!(l.framework)) throw new UserError(`Start a matching assessment before creating this report.`);
    return doc(`${l.framework.shortName} ${type === "iso-gap" ? "gap analysis" : type === "ai-maturity" ? "assessment" : "readiness report"}`, [...assessmentSections(l), { heading: "Responsibilities and target dates", blocks: [table(actionHead, actionRows(await actions("and a.source_type = 'assessments' and a.source_id = $2", [l.assessment.id])), actionWidths)] }, { heading: "Methodology", blocks: methodology }, { heading: "Limitations", blocks: limits(l.framework.name) }]);
  }
  if (type === "risk-register") {
    const rs = await risks(), counts = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]);
    for (const r of rs) counts[r.residual_likelihood - 1]![r.residual_impact - 1]!++;
    return doc("Risk register", [{ heading: "Summary", blocks: [{ type: "metrics", items: [{ label: "Open risks", value: String(rs.length) }, { label: "Scoring 15 or more", value: String(rs.filter((r) => r.residual_score >= 15).length) }, { label: "Accepted", value: String(rs.filter((r) => r.status === "accepted").length) }, { label: "Overdue for review", value: String(rs.filter((r) => r.review_date && r.review_date < t).length) }] }] }, { heading: "Risk after controls", blocks: [{ type: "heatmap", counts }] }, { heading: "Register", blocks: [table(riskHead, rs.map(riskRow), riskWidths)] }, { heading: "Treatment plans", blocks: [table(["Ref", "Existing controls", "Plan"], rs.map((r) => [r.ref, r.existing_controls ?? "", r.treatment_plan || r.acceptance_note || ""]), [10, 42, 48])] }, { heading: "Methodology", blocks: [p("Risks are scored from 1 to 5 for likelihood and for impact. The two are multiplied. Before means before controls. After means with the listed controls working.")] }, { heading: "Limitations", blocks: limits() }]);
  }
  if (type === "internal-audit") {
    const [a] = await q(`select a.*, p.name as lead from audits a left join people p on p.id = a.lead_auditor_id where a.org_id = $1 ${opts.auditId ? "and a.id = $2" : "and a.archived_at is null"} order by a.planned_start desc nulls last limit 1`, opts.auditId ? [orgId, opts.auditId] : [orgId]);
    if (!a) throw new UserError("Plan an audit before creating this report.");
    const items = await q("select * from audit_items where org_id = $1 and audit_id = $2 order by position", [orgId, a.id]);
    const fs = await q("select f.*, p.name as owner from findings f left join people p on p.id = f.owner_id where f.org_id = $1 and f.audit_id = $2 and f.archived_at is null order by f.ref", [orgId, a.id]);
    const label = ({ internal: "Internal audit", supplier: "Supplier review", readiness: "Readiness assessment" } as Record<string, string>)[a.type]!;
    return doc(`${label}: ${a.title}`, [
      { heading: "Executive summary", blocks: [p(a.summary || "No summary has been written yet."), { type: "metrics", items: [["major", "Major"], ["minor", "Minor"], ["observation", "Observations"], ["improvement", "Improvements"]].map(([k, n]) => ({ label: n!, value: String(fs.filter((f) => f.type === k).length) })) }, p(a.conclusion || "No conclusion has been recorded yet.")] },
      { heading: "Objective, scope and criteria", blocks: [p(`Objective: ${a.objective || "Not recorded"}`), p(`Scope: ${a.scope || "Not recorded"}`), p(`Criteria: ${a.criteria || "Not recorded"}`), p(`Dates: ${fmtDate(a.planned_start) || "not set"} to ${fmtDate(a.planned_end) || "not set"}. Lead auditor: ${a.lead ?? "not assigned"}.`), p(a.independence_confirmed ? "The auditor confirmed they do not manage or perform the work audited." : `Independence was not confirmed. ${a.conflict_note || "No conflict handling has been recorded."}`)] },
      { heading: "Findings", blocks: fs.length ? fs.flatMap((f): Block[] => [{ type: "callout", title: `${f.ref}: ${f.title}`, tone: f.type === "major" ? "bad" : f.type === "minor" ? "warn" : "info", text: `${cap(f.type)}. ${f.reference ? `Requirement: ${f.reference}. ` : ""}${f.detail ?? ""}` }, p(`Root cause: ${f.root_cause || "to be established"}. Owner: ${f.owner ?? "unassigned"}. Due: ${fmtDate(f.due_date) || "not set"}. Status: ${cap(f.status)}.`)]) : [p("No findings were raised.")] },
      { heading: "Checklist and evidence", blocks: [table(["Reference", "Question", "Result", "Notes and evidence"], items.map((i) => [i.reference ?? "", i.question, cap(i.result), [i.notes, i.evidence_note && `Evidence: ${i.evidence_note}`, i.interviewee && `Spoke to: ${i.interviewee}`].filter(Boolean).join(" ")]), [14, 38, 14, 34])] },
      { heading: "Limitations", blocks: [p("An audit looks at samples. Not finding a problem does not prove that none exists."), ...limits()] }]);
  }
  if (type === "corrective-action") {
    const as = await actions(), fs = await q("select f.*, p.name as owner from findings f left join people p on p.id = f.owner_id where f.org_id = $1 and f.archived_at is null order by f.due_date nulls last", [orgId]);
    const open = as.filter((x) => !["done", "verified"].includes(x.status));
    return doc("Corrective action report", [{ heading: "Summary", blocks: [{ type: "metrics", items: [{ label: "Open actions", value: String(open.length) }, { label: "Overdue", value: String(open.filter((x) => x.due_date && x.due_date < t).length) }, { label: "Open findings", value: String(fs.filter((f) => f.status !== "closed").length) }, { label: "Completed", value: String(as.length - open.length) }] }] }, { heading: "Findings and root causes", blocks: [table(["Ref", "Finding", "Root cause", "Owner", "Due", "Status"], fs.map((f) => [f.ref, f.title, f.root_cause || "To be established", f.owner ?? "Unassigned", fmtDate(f.due_date), cap(f.status)]), [8, 28, 28, 14, 12, 10])] }, { heading: "Actions", blocks: [table(actionHead, actionRows(as), actionWidths)] }, { heading: "Limitations", blocks: limits() }]);
  }
  const training = () => q("select e.*, p.name, p.department, c.title from enrolments e join people p on p.id = e.person_id join courses c on c.slug = e.course_slug where e.org_id = $1 and e.archived_at is null order by e.due_date nulls last, p.name", [orgId]);
  if (type === "training") {
    const es = await training(), done = es.filter((e) => e.status === "completed"), late = es.filter((e) => e.status !== "completed" && e.due_date && e.due_date < t);
    const deps = [...new Set(es.map((e) => (e.department as string) ?? "No department"))].sort(), byCourse = [...new Set(es.map((e) => e.title as string))].sort();
    return doc("Training report", [{ heading: "Summary", blocks: [{ type: "metrics", items: [{ label: "Assigned", value: String(es.length) }, { label: "Completed", value: String(done.length) }, { label: "Overdue", value: String(late.length) }, { label: "Completion", value: es.length ? `${Math.floor((done.length / es.length) * 100)}%` : "n/a" }] }] }, { heading: "Completion by department", blocks: [{ type: "bars", items: deps.map((d) => { const x = es.filter((e) => (e.department ?? "No department") === d); return { label: d, value: Math.floor((x.filter((e) => e.status === "completed").length / x.length) * 100), note: `${x.length} assigned` }; }) }] }, { heading: "By course", blocks: [table(["Course", "Assigned", "Completed", "Average score"], byCourse.map((c) => { const x = es.filter((e) => e.title === c), d = x.filter((e) => e.status === "completed" && e.score !== null); return [c, String(x.length), String(d.length), d.length ? `${Math.round(d.reduce((s, e) => s + e.score, 0) / d.length)}%` : ""]; }), [52, 16, 16, 16])] }, { heading: "Overdue", blocks: [table(["Person", "Department", "Course", "Due"], late.map((e) => [e.name, e.department ?? "", e.title, fmtDate(e.due_date)]), [26, 20, 38, 16])] }, { heading: "Limitations", blocks: [p("Certificates show completion of Certivanta courses. They are not accredited qualifications.")] }]);
  }
  const all = await latestAssessments(q, orgId), rs = await risks(), oa = await openActions();
  if (type === "roadmap") {
    const blockers = all.flatMap((l) => l.result.recommendations.filter((r) => r.blocker).map((r) => [l.framework.shortName, r.title, r.detail, `${r.effortDays} days`]));
    const rest = all.flatMap((l) => l.result.recommendations.filter((r) => !r.blocker).map((r) => ({ p: r.priority, row: [l.framework.shortName, r.title, r.detail, `${r.effortDays} days`] })));
    const h = ["Framework", "Action", "Detail", "Effort"], w = [17, 28, 43, 12];
    return doc("30, 60 and 90 day roadmap", [{ heading: "How this plan is ordered", blocks: [p("Mandatory requirements come first, then high-priority gaps, then the rest. Effort is an estimate for planning. Dates should be agreed with the people doing the work.")] }, { heading: `Days 1 to 30: clear blockers (by ${fmtDate(addDays(t, 30))})`, blocks: [table(h, blockers.slice(0, 20), w)] }, { heading: `Days 31 to 60: high priorities (by ${fmtDate(addDays(t, 60))})`, blocks: [table(h, rest.filter((x) => ["critical", "high"].includes(x.p)).slice(0, 15).map((x) => x.row), w)] }, { heading: `Days 61 to 90: strengthen and prove (by ${fmtDate(addDays(t, 90))})`, blocks: [table(h, rest.filter((x) => ["medium", "low"].includes(x.p)).slice(0, 15).map((x) => x.row), w), p("Finish with an internal check of evidence and a management review.")] }, { heading: "Actions already assigned", blocks: [table(actionHead, actionRows(oa), actionWidths)] }, { heading: "Limitations", blocks: limits() }]);
  }
  // executive-summary, monthly, board
  const es = await training(), late = oa.filter((x) => x.due_date && x.due_date < t);
  const inc = await q("select * from incidents where org_id = $1 and archived_at is null and created_at > now() - interval '30 days' order by created_at desc", [orgId]);
  const pol = await q("select * from policies where org_id = $1 and archived_at is null and status = 'published' and review_date < $2 order by review_date", [orgId, t]);
  const overall: Block[] = [{ type: "metrics", items: [{ label: "Frameworks assessed", value: String(all.length) }, { label: "Blockers", value: String(all.reduce((s, l) => s + l.result.blockers.length, 0)) }, { label: "Overdue actions", value: String(late.length) }, { label: "Risks at 15 or more", value: String(rs.filter((r) => r.residual_score >= 15).length) }] }, table(["Framework", "Readiness", "Status", "Confidence"], all.map((l) => [l.framework.shortName, `${l.result.score}%`, l.result.headline, `${l.result.confidence}%`]), [34, 16, 34, 16])];
  const blocked = all.reduce((n, l) => n + l.result.blockers.length, 0);
  const sections: ReportDoc["sections"] = [{ heading: "Position at a glance", blocks: overall }, { heading: "What is stopping you", blocks: [table(["Framework", "Requirement", "Next step"], all.flatMap((l) => l.result.blockers.map((b) => [l.framework.shortName, b.text, b.title])).slice(0, type === "board" ? 8 : 20), [22, 44, 34]), ...(blocked > (type === "board" ? 8 : 20) ? [p(`Showing the first ${type === "board" ? 8 : 20} of ${blocked}. The full list is in each framework's own report.`)] : [])] }, { heading: "Top risks", blocks: [table(riskHead, rs.slice(0, 5).map(riskRow), riskWidths)] }];
  if (type === "board") sections.push({ heading: "Decisions needed", blocks: [listOr([rs.some((r) => r.residual_score >= 15) ? `Agree how to treat ${rs.filter((r) => r.residual_score >= 15).length} risks at or above 15.` : "", late.length ? `Confirm resources for ${late.length} overdue actions.` : "", pol.length ? `Approve reviews for ${pol.length} overdue policies.` : "", all.some((l) => l.result.blockers.length) ? "Hold external assessment bookings until blockers are closed." : ""].filter(Boolean), "No decisions are needed this time.")] });
  else sections.push({ heading: "Overdue actions", blocks: [table(actionHead, actionRows(late), actionWidths)] });
  if (type === "monthly") sections.push({ heading: "Incidents in the last 30 days", blocks: [table(["Ref", "Incident", "Severity", "Status"], inc.map((i) => [i.ref, i.title, cap(i.severity), cap(i.status)]), [12, 52, 18, 18])] }, { heading: "Policies overdue for review", blocks: [table(["Ref", "Policy", "Review was due"], pol.map((x) => [x.ref, x.title, fmtDate(x.review_date)]), [14, 60, 26])] });
  sections.push({ heading: "Training", blocks: [p(es.length ? `${es.filter((e) => e.status === "completed").length} of ${es.length} assignments are complete. ${es.filter((e) => e.status !== "completed" && e.due_date && e.due_date < t).length} are overdue.` : "No training has been assigned.")] }, { heading: "Methodology", blocks: methodology }, { heading: "Limitations", blocks: limits() });
  return doc(type === "board" ? "Board report" : type === "monthly" ? `Monthly compliance report, ${new Date(t + "T12:00:00Z").toLocaleDateString("en-GB", { month: "long", year: "numeric" })}` : "Executive summary", sections);
}
/** Stores the finished report as a snapshot, so an approved report can never change afterwards. */
export async function saveReport(q: Query, orgId: string, userId: string | null, d: ReportDoc) {
  const ref = await nextId(q, orgId, "RP");
  const [r] = await q("insert into reports (org_id, ref, type, title, version, snapshot, created_by) values ($1,$2,$3,$4,(select count(*) + 1 from reports where org_id = $1 and type = $3 and title = $4),$5,$6) returning id, ref, version", [orgId, ref, d.type, d.title, JSON.stringify(d), userId]);
  return r as { id: string; ref: string; version: number };
}
