"""Builds reports from stored records. Nothing is invented: an empty record set yields a report that says so."""
from collections import Counter
from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime, timedelta
from typing import Any
from uuid import UUID

from psycopg import AsyncConnection

from ..db import many, one
from .model import Bars, Facts, Item, Report, Section, Table, Text

SEV = ["critical", "high", "medium", "low", "info"]
OPEN = ("open", "in_progress")
TEMPLATES: dict[str, dict[str, Any]] = {
    "security_assessment": {"name": "Security assessment", "needs": "engagement", "description": "Scope, authorisation, results and remediation for one engagement."},
    "findings": {"name": "Penetration testing findings", "needs": "engagement", "description": "Full technical detail for every finding in an engagement."},
    "incident": {"name": "Incident investigation", "needs": "incident", "description": "Timeline, alerts, evidence, resolution and review for one incident."},
    "evidence": {"name": "Digital evidence", "needs": "case", "description": "Evidence register, integrity results and chain of custody for one case."},
    "monthly_summary": {"name": "Monthly security summary", "needs": None, "description": "What was opened, closed and is still outstanding in the last 30 days."},
    "remediation": {"name": "Vulnerability remediation", "needs": None, "description": "Outstanding findings by severity, age and due date, with saved advisories."},
    "executive": {"name": "Executive security overview", "needs": None, "description": "One-page position for a non-technical reader."},
    "learning": {"name": "Learning progress", "needs": None, "description": "Lessons, labs, study time and certifications. Personal to you."},
    "microsoft": {"name": "Microsoft 365 security review", "needs": "snapshot", "description": "Dashboard results from an imported or synthetic tenant report."},
    "risk_register": {"name": "Risk register", "needs": None, "description": "Every recorded risk with scoring and treatment."},
}


def label(v: Any) -> str:
    if v is None or v == "": return "Not recorded"
    if isinstance(v, bool): return "Yes" if v else "No"
    if isinstance(v, datetime): return v.astimezone(UTC).strftime("%d %b %Y %H:%M UTC")
    if isinstance(v, date): return v.strftime("%d %b %Y")
    return str(v)


def words(v: str | None) -> str: return (v or "").replace("_", " ").capitalize()
def plural(n: int, thing: str) -> str: return f"{n} {thing}{'' if n == 1 else 's'}"
def by_severity(rows: list[dict[str, Any]]) -> list[tuple[str, float]]:
    c = Counter(r["severity"] for r in rows); return [(words(s), c[s]) for s in SEV]


async def _record(c: AsyncConnection, table: str, id: Any, org: str) -> dict[str, Any]:
    from psycopg import sql
    try: row = await one(c, sql.SQL("select * from public.{} where id=%s and org_id=%s").format(sql.Identifier(table)), [UUID(str(id)), org])
    except ValueError: row = None
    if not row: raise ValueError("The record this report is about no longer exists")
    return row


def finding_items(rows: list[dict[str, Any]]) -> list[Item]:
    return [Item(f["title"], f["severity"], [("Status", words(f["status"])), ("Asset", f.get("asset_name")), ("CVSS", f"{f['cvss_score']} ({f['cvss_vector']})" if f["cvss_score"] is not None else "Not scored"), ("Found", f["found_on"]), ("Due", f["due_on"])],
                 [(t, f[k]) for t, k in (("Description", "description"), ("Impact", "impact"), ("Recommendation", "recommendation"), ("References", "reference_links")) if f[k]]) for f in rows]


FINDINGS = """select f.*, a.name asset_name, e.name engagement_name from findings f left join assets a on a.id=f.asset_id left join engagements e on e.id=f.engagement_id
    where f.org_id=%(org)s {} order by array_position(array['critical','high','medium','low','info'], f.severity::text), f.created_at"""


async def security_assessment(c, org, p, r: Report, detail: bool = False) -> None:
    e = await _record(c, "engagements", p.get("engagement_id"), org); a = {"org": org, "id": e["id"]}
    client = await one(c, "select name from clients where id=%s", [e["client_id"]])
    findings = await many(c, FINDINGS.format("and f.engagement_id=%(id)s and f.status <> 'false_positive'"), a)
    assets = await many(c, "select * from assets where engagement_id=%s order by scope desc, name", [e["id"]])
    auths = await many(c, "select * from authorisations where engagement_id=%s order by valid_from", [e["id"]])
    checks = await many(c, "select * from checklist_items where engagement_id=%s order by position", [e["id"]])
    retests = await many(c, "select r.*, f.title from retests r join findings f on f.id=r.finding_id where f.engagement_id=%s order by r.tested_on", [e["id"]])
    r.subtitle = e["name"]; outstanding = [f for f in findings if f["status"] in OPEN]; worst = next((s for s in SEV if any(f["severity"] == s for f in outstanding)), None)
    r.summary = e["executive_summary"] or (f"This engagement recorded {plural(len(findings), 'finding')}, of which {len(outstanding)} remain outstanding." + (f" The most severe outstanding finding is rated {worst}." if worst else " Nothing is outstanding."))
    r.sections.append(Section("Engagement", [Facts([("Client", client["name"] if client else None), ("Type", words(e["kind"])), ("Status", words(e["status"])), ("Dates", f"{label(e['starts_on'])} to {label(e['ends_on'])}"), ("Methodology", e["methodology"].upper().replace("_", " "))]),
                                          *([Text(e["objectives"])] if e["objectives"] else [])]))
    r.sections.append(Section("Authorisation and scope", [Table("Written authorisation", ["Signatory", "Role", "Reference", "Valid"], [[x["signatory_name"], x["signatory_role"], x["reference"], f"{label(x['valid_from'])} to {label(x['valid_to'])}"] for x in auths]) if auths else Text("No written authorisation has been recorded for this engagement."),
                                                       *([Text("Rules of engagement\n" + e["rules_of_engagement"])] if e["rules_of_engagement"] else []),
                                                       Table("Assets", ["Asset", "Type", "Identifier", "Scope"], [[x["name"], words(x["kind"]), x["identifier"], words(x["scope"])] for x in assets])]))
    r.sections.append(Section("Results", [Bars("Findings by severity", by_severity(findings)), Table("Summary of findings", ["Finding", "Severity", "CVSS", "Status"], [[f["title"], words(f["severity"]), f["cvss_score"], words(f["status"])] for f in findings], [.55, .15, .1, .2])]))
    if detail: r.sections.append(Section("Technical findings", finding_items(findings) or [Text("No findings have been recorded.")]))
    else: r.sections.append(Section("Recommendations", [Table("Recommended actions", ["Finding", "Recommendation"], [[f["title"], f["recommendation"] or "No recommendation recorded"] for f in outstanding], [.35, .65])]))
    if retests: r.sections.append(Section("Retesting", [Table("Retest results", ["Finding", "Tested", "Result", "Notes"], [[x["title"], x["tested_on"], words(x["result"]), x["notes"]] for x in retests])]))
    if checks:
        done = sum(x["status"] in ("done", "not_applicable") for x in checks)
        r.sections.append(Section("Methodology coverage", [Text(f"{done} of {len(checks)} checklist items are complete or not applicable."), Table("Checklist", ["Phase", "Item", "Status"], [[x["phase"], x["title"], words(x["status"])] for x in checks], [.25, .55, .2])]))
    r.contains_demo = e["is_demo"]


async def findings(c, org, p, r) -> None: await security_assessment(c, org, p, r, detail=True)


async def incident(c, org, p, r) -> None:
    i = await _record(c, "incidents", p.get("incident_id"), org)
    events = await many(c, "select * from incident_events where incident_id=%s order by occurred_at", [i["id"]])
    alerts = await many(c, "select * from alerts where incident_id=%s order by first_seen", [i["id"]])
    ev = await many(c, "select * from evidence where incident_id=%s order by reference", [i["id"]]); tasks = await many(c, "select * from tasks where incident_id=%s order by created_at", [i["id"]])
    notes = await many(c, "select * from notes where entity_type='incident' and entity_id=%s order by created_at", [i["id"]])
    r.subtitle = f"{i['reference']} {i['title']}"
    r.summary = i["description"] or "No description has been recorded for this incident."
    r.sections.append(Section("Incident record", [Facts([("Status", words(i["status"])), ("Category", words(i["category"])), ("Severity", words(i["severity"])), ("Priority", i["priority"].upper()), ("Detected", i["detected_at"]), ("Resolved", i["resolved_at"])])]))
    r.sections.append(Section("Timeline", [Table("Events", ["Time", "Kind", "Event", "Detail"], [[x["occurred_at"], words(x["kind"]), x["title"], x["detail"]] for x in events], [.2, .13, .27, .4])]))
    r.sections.append(Section("Alerts considered", [*[Item(x["title"], x["severity"], [("Confidence", words(x["confidence"])), ("Seen", f"{label(x['first_seen'])} to {label(x['last_seen'])}")], [("What was observed", x["summary"]), ("Why this confidence", x["confidence_reason"])]) for x in alerts], Text("Alerts describe observations that match a rule. They do not by themselves confirm a compromise.")]))
    if notes: r.sections.append(Section("Analyst notes", [Text(f"{label(n['created_at'])}\n{n['body']}") for n in notes]))
    if ev: r.sections.append(Section("Evidence", [Table("Attached evidence", ["Reference", "Title", "SHA-256"], [[x["reference"], x["title"], x["sha256"]] for x in ev], [.13, .32, .55])]))
    if tasks: r.sections.append(Section("Remediation", [Table("Actions", ["Action", "Status", "Due"], [[x["title"], words(x["status"]), x["due_on"]] for x in tasks], [.6, .2, .2])]))
    r.sections.append(Section("Resolution and review", [Text(i["resolution"] or "No resolution has been recorded."), *[Text(f"{t}\n{i[k]}") for t, k in (("What happened", "review_what_happened"), ("What went well", "review_went_well"), ("What to improve", "review_improve")) if i[k]]]))
    r.contains_demo = i["is_demo"]


async def evidence(c, org, p, r) -> None:
    k = await _record(c, "cases", p.get("case_id"), org)
    ev = await many(c, "select e.*, f.original_name, f.size_bytes from evidence e left join files f on f.id=e.file_id where case_id=%s order by reference", [k["id"]])
    cust = await many(c, "select x.*, e.reference from custody_events x join evidence e on e.id=x.evidence_id where e.case_id=%s order by x.id", [k["id"]])
    checked = sum(bool(x["last_verified_ok"]) for x in ev); bad = [x["reference"] for x in ev if x["last_verified_ok"] is False]
    r.subtitle = f"{k['reference']} {k['title']}"
    r.summary = (k["description"] or "") + f"\n{plural(len(ev), 'item')} registered. {checked} passed the most recent integrity check." + (f" The check failed for {', '.join(bad)}." if bad else "")
    r.notice = "This report records how evidence was handled in BLACKFORGE. It is not a certification and makes no claim about legal admissibility."
    r.sections.append(Section("Case", [Facts([("Status", words(k["status"])), ("Lead", k["lead_name"]), ("Opened", k["opened_on"]), ("Closed", k["closed_on"]), ("Retention until", k["retention_until"]), ("Legal hold", k["legal_hold"])])]))
    r.sections.append(Section("Evidence register", [Item(f"{x['reference']} {x['title']}", None, [("Kind", words(x["kind"])), ("File", x["original_name"]), ("Size", f"{x['size_bytes']:,} bytes" if x["size_bytes"] is not None else None), ("SHA-256", x["sha256"]), ("Collected", x["collected_at"]), ("Collected by", x["collected_by"]), ("Source", x["source_location"]),
        ("Integrity", "Not yet verified" if x["last_verified_at"] is None else f"{'Matches' if x['last_verified_ok'] else 'DOES NOT MATCH'} registration, checked {label(x['last_verified_at'])}")], [("Description", x["description"])] if x["description"] else []) for x in ev] or [Text("No evidence has been registered.")]))
    r.sections.append(Section("Chain of custody", [Table("Custody events", ["Time", "Item", "Action", "From", "To", "Reason"], [[x["occurred_at"], x["reference"], words(x["action"]), x["from_party"], x["to_party"], x["reason"]] for x in cust], [.2, .11, .14, .15, .15, .25])]))
    r.contains_demo = k["is_demo"]


async def monthly_summary(c, org, p, r) -> None:
    since = datetime.now(UTC) - timedelta(days=30); a = {"org": org, "since": since}
    f = await many(c, FINDINGS.format("and f.created_at >= %(since)s"), a); closed = await many(c, "select title, severity, remediated_on from findings where org_id=%(org)s and remediated_on >= %(since)s::date order by remediated_on", a)
    inc = await many(c, "select * from incidents where org_id=%(org)s and (created_at >= %(since)s or status not in ('resolved','closed')) order by created_at", a); al = await many(c, "select severity, status from alerts where org_id=%(org)s and created_at >= %(since)s", a)
    adv = await many(c, "select v.external_id, v.title, v.vendor, s.status, v.due_on from saved_advisories s join advisories v on v.id=s.advisory_id where s.org_id=%(org)s and s.updated_at >= %(since)s order by v.due_on nulls last", a)
    r.subtitle = f"{label(since.date())} to {label(date.today())}"
    r.summary = f"In the last 30 days {plural(len(f), 'finding')} and {plural(len(al), 'alert')} were recorded, and {plural(len(closed), 'finding')} remediated. {plural(sum(i['status'] not in ('resolved', 'closed') for i in inc), 'incident')} remain open."
    r.sections += [Section("Findings", [Bars("Opened, by severity", by_severity(f)), Table("Remediated", ["Finding", "Severity", "Date"], [[x["title"], words(x["severity"]), x["remediated_on"]] for x in closed], [.6, .2, .2])]),
                   Section("Alerts", [Bars("Raised, by severity", by_severity(al)), Bars("Triage", [(words(s), sum(x["status"] == s for x in al)) for s in ("new", "triaged", "escalated", "dismissed")])]),
                   Section("Incidents", [Table("Open or opened this period", ["Reference", "Title", "Severity", "Status"], [[x["reference"], x["title"], words(x["severity"]), words(x["status"])] for x in inc], [.15, .5, .15, .2])]),
                   Section("Advisories reviewed", [Table("Saved advisories", ["Advisory", "Title", "Vendor", "Review", "Due"], [[x["external_id"], x["title"], x["vendor"], words(x["status"]), x["due_on"]] for x in adv], [.18, .38, .16, .14, .14])])]
    r.contains_demo = any(x["is_demo"] for x in f + inc)


async def remediation(c, org, p, r) -> None:
    rows = await many(c, FINDINGS.format("and f.status in ('open','in_progress')"), {"org": org}); today = date.today(); late = [x for x in rows if x["due_on"] and x["due_on"] < today]
    r.summary = f"{plural(len(rows), 'finding')} outstanding, {len(late)} past the due date."
    r.sections += [Section("Position", [Bars("Outstanding by severity", by_severity(rows)), Bars("Age", [(n, sum(lo <= (today - x["found_on"]).days < hi for x in rows)) for n, lo, hi in (("Under 30 days", -9999, 30), ("30 to 89 days", 30, 90), ("90 days or more", 90, 99999))])]),
                   Section("Outstanding findings", [Table("In priority order", ["Finding", "Severity", "Engagement", "Due", "Status"], [[x["title"], words(x["severity"]), x["engagement_name"], x["due_on"], words(x["status"])] for x in rows], [.4, .12, .2, .14, .14])]), Section("Actions", [Table("Recommendations", ["Finding", "Recommendation"], [[x["title"], x["recommendation"] or "No recommendation recorded"] for x in rows], [.35, .65])])]
    r.contains_demo = any(x["is_demo"] for x in rows)


async def executive(c, org, p, r) -> None:
    f = await many(c, FINDINGS.format("and f.status <> 'false_positive'"), {"org": org}); out = [x for x in f if x["status"] in OPEN]; fixed = sum(x["status"] in ("remediated", "closed") for x in f)
    inc = await many(c, "select * from incidents where org_id=%s and status not in ('resolved','closed') order by severity", [org]); risks = await many(c, "select * from risks where org_id=%s and status='open' order by likelihood*impact desc limit 5", [org])
    serious = [x for x in out if x["severity"] in ("critical", "high")]
    r.summary = f"{plural(len(serious), 'serious finding')} (critical or high) and {plural(len(inc), 'incident')} are open. {fixed} of {len(f)} recorded findings have been fixed." if f or inc else "There are no findings or open incidents on record. That reflects what has been entered here, not an assurance that none exist."
    r.sections += [Section("Where we stand", [Bars("Outstanding findings", by_severity(out)), Facts([("Findings fixed", f"{fixed} of {len(f)}"), ("Open incidents", len(inc)), ("Open risks shown", len(risks))])]), Section("What needs a decision", [Table("Serious findings", ["Issue", "Severity", "Why it matters", "Due"], [[x["title"], words(x["severity"]), x["impact"], x["due_on"]] for x in serious[:10]], [.3, .13, .42, .15]), Table("Highest risks", ["Risk", "Score (of 25)", "Treatment", "Owner"], [[x["title"], x["likelihood"] * x["impact"], words(x["treatment"]), x["owner"]] for x in risks])])]
    r.contains_demo = any(x["is_demo"] for x in f + inc + risks)


async def learning(c, org, p, r) -> None:
    from ..learning import activity_days, local_today, streak
    u = p["user_id"]
    paths = await many(c, """select p.title, count(l.slug) total, count(g.id) filter (where g.status='complete') done from learning_paths p join lessons l on l.path_slug=p.slug left join lesson_progress g on g.path_slug=l.path_slug and g.lesson_slug=l.slug and g.user_id=%s
        group by p.slug, p.title, p.position having count(g.id) > 0 order by p.position""", [u])
    labs = await many(c, "select distinct on (a.lab_slug) l.title, a.score, a.max_score, a.passed, a.created_at from lab_attempts a join labs l on l.slug=a.lab_slug where a.user_id=%s order by a.lab_slug, a.score desc", [u])
    certs = await many(c, "select * from certifications where user_id=%s order by target_on", [u]); t = await one(c, "select (select coalesce(sum(amount),0) from xp_events where user_id=%(u)s) xp, (select coalesce(sum(minutes),0) from study_sessions where user_id=%(u)s and not planned) minutes", {"u": u})
    run = streak(await activity_days(c, u), await local_today(c, u))
    r.summary = f"{sum(x['done'] for x in paths)} lessons complete, {sum(x['passed'] for x in labs)} labs passed, {t['xp']:,} XP and {t['minutes'] / 60:.1f} hours of recorded study. Current streak: {plural(run, 'day')}."
    r.sections += [Section("Learning paths", [Table("Progress", ["Path", "Lessons complete"], [[x["title"], f"{x['done']} of {x['total']}"] for x in paths], [.7, .3])]), Section("Labs", [Table("Best attempts", ["Lab", "Score", "Result", "Date"], [[x["title"], f"{x['score']} / {x['max_score']}", "Passed" if x["passed"] else "Not passed", x["created_at"]] for x in labs])]),
                   Section("Certifications", [Table("Tracker", ["Certification", "Status", "Target", "Passed", "Expires"], [[x["name"], words(x["status"]), x["target_on"], x["passed_on"], x["expires_on"]] for x in certs])])]
    r.notice = "Self-directed study recorded in BLACKFORGE. Not a certificate or qualification."


async def microsoft(c, org, p, r) -> None:
    s = await _record(c, "msft_snapshots", p.get("snapshot_id"), org); d = s["data"]
    r.subtitle = s["label"]; found = d.get("findings", []); r.summary = f"{plural(len(found), 'item')} to review, based on {'a synthetic demonstration tenant' if s['origin'] == 'synthetic' else 'imported reports'}."
    r.notice = "Synthetic data. It does not describe any real tenant." if s["origin"] == "synthetic" else "Based only on the reports you imported, as at their export time."
    summary = d.get("summary", {}); flat = [(words(k), v) for k, v in summary.items() if not isinstance(v, dict | list)]
    r.sections.append(Section("Overview", [Facts(flat)]))
    for k, v in summary.items():
        if isinstance(v, dict) and v:
            rows = [(words(a), b) for a, b in v.items() if isinstance(b, int | float) and not isinstance(b, bool)]
            other = [(words(a), b) for a, b in v.items() if isinstance(b, str | bool)]
            if rows or other: r.sections.append(Section(words(k), [Facts([*other, *rows])]))
    r.sections.append(Section("Items to review", [Item(x.get("title", ""), x.get("severity"), [], [(words(k), str(x[k])) for k in ("detail", "summary", "recommendation") if x.get(k)]) for x in found] or [Text("Nothing was flagged.")])); r.contains_demo = s["origin"] == "synthetic"


async def risk_register(c, org, p, r) -> None:
    rows = await many(c, "select * from risks where org_id=%s order by likelihood*impact desc, title", [org]); r.summary = f"{plural(len(rows), 'risk')} recorded, {sum(x['status'] == 'open' for x in rows)} open. Scores are likelihood multiplied by impact, each from 1 to 5."
    r.sections += [Section("Register", [Table("Risks", ["Risk", "L", "I", "Score", "Treatment", "Owner", "Review", "Status"], [[x["title"], x["likelihood"], x["impact"], x["likelihood"] * x["impact"], words(x["treatment"]), x["owner"], x["review_on"], words(x["status"])] for x in rows], [.3, .05, .05, .09, .13, .14, .14, .1])]),
                   Section("Treatment plans", [Item(x["title"], None, [("Category", x["category"])], [("Description", x["description"] or ""), ("Plan", x["treatment_plan"] or "No plan recorded")]) for x in rows])]
    r.contains_demo = any(x["is_demo"] for x in rows)


BUILDERS: dict[str, Callable[..., Awaitable[None]]] = {k: globals()[k] for k in TEMPLATES}


async def build(c: AsyncConnection, org: str, template: str, params: dict[str, Any], title: str, user: str | None) -> Report:
    o = await one(c, "select name from organisations where id=%s", [org]); u = await one(c, "select display_name from profiles where id=%s", [user]) if user else None
    r = Report(title, TEMPLATES[template]["name"], o["name"], (u or {}).get("display_name") or "BLACKFORGE", datetime.now(UTC))
    await BUILDERS[template](c, org, {**params, "user_id": user}, r)
    return r
