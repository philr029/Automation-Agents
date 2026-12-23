"""Labelled demonstration data: fictional organisations, reserved addresses, and is_demo set on every row so it can be removed cleanly."""
import json
import re
from datetime import UTC, date, datetime, timedelta
from typing import Any

from psycopg import sql

from .cvss import score
from .db import insert_sql, many, one, system_tx
from .storage import storage

V = {"rce": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", "auth": "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N", "info": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N", "xss": "CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N", "local": "CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H"}
# title, severity, vector, status, found days ago, due in days, fixed days ago, asset index, category, description, impact, recommendation
FINDINGS: list[tuple[Any, ...]] = [
    ("Remote management interface reachable without MFA", "critical", "auth", "in_progress", 12, -2, None, 0, "Identity", "The VPN appliance’s administration page accepts a password alone from any network.", "One reused or phished password would give control of the network edge.", "Restrict the interface to the management network and require phishing-resistant MFA for every administrator."),
    ("Unsupported operating system on file server", "critical", "rce", "open", 20, 5, None, 1, "Patch management", "FS-02 runs a release that no longer receives security updates.", "Publicly known weaknesses will stay open permanently.", "Migrate shares to a supported release. Until then, isolate the host and limit SMB to named clients."),
    ("Shared local administrator password", "high", "local", "open", 26, 9, None, 2, "Identity", "Every sampled workstation uses the same local administrator password.", "Compromise of one laptop becomes compromise of all of them.", "Deploy Windows LAPS and rotate the existing password."),
    ("Customer portal exposes order records by reference", "high", "auth", "remediated", 58, -20, 24, 3, "Access control", "Changing the reference in a request returned another customer’s test order.", "Any signed-in customer could read other customers’ orders.", "Check ownership on the server for every record request."),
    ("Stored script in support ticket subject", "medium", "xss", "closed", 60, -25, 31, 3, "Input handling", "Ticket subjects were shown to staff without output encoding.", "A crafted ticket could act as the member of staff reading it.", "Encode on output and add a content security policy."),
    ("Legacy TLS versions accepted", "medium", "info", "closed", 61, -30, 40, 3, "Configuration", "The portal negotiated TLS 1.0 and 1.1.", "Traffic could be weakened by an attacker on the network path.", "Allow TLS 1.2 and later only."),
    ("Backups stored on the same storage array", "high", "rce", "accepted", 41, 60, None, 1, "Resilience", "Backup copies share hardware and credentials with production.", "Ransomware could remove the ability to recover.", "Keep one offline or immutable copy and test restoring from it."),
    ("Excessive permissions on finance share", "medium", "local", "open", 19, 21, None, 1, "Access control", "Domain Users can modify files on the finance share.", "Records could be altered without authority.", "Replace the broad grant with a finance group and review quarterly."),
    ("No alert on new mailbox forwarding rules", "medium", "info", "in_progress", 11, 14, None, 4, "Monitoring", "Creating an external forwarding rule raises no alert.", "Business email compromise could go unnoticed.", "Block external auto-forwarding and alert on inbox rule changes."),
    ("Verbose server version headers", "low", "info", "remediated", 57, None, 45, 3, "Configuration", "Responses disclose exact software versions.", "Slightly eases targeting.", "Suppress version details in responses."),
    ("Stale guest accounts in tenant", "medium", "info", "open", 33, 3, None, 4, "Identity", "Fourteen guest accounts have not signed in for 180 days.", "Unowned access persists.", "Start quarterly access reviews and remove inactive guests."),
    ("Printer management page uses default credentials", "low", "info", "remediated", 72, None, 50, 0, "Configuration", "Two printers accepted the vendor’s default sign-in.", "Scanned documents could be read.", "Set unique credentials and segment printers."),
    ("Missing audit log retention", "info", None, "open", 9, 40, None, 4, "Monitoring", "Audit records are kept for the default period only.", "Older activity cannot be investigated.", "Agree a retention period and export logs to longer-term storage."),
]


def recent(raw: bytes) -> bytes:
    """Moves ISO dates in a text sample so its newest event happened yesterday. Times of day and gaps are unchanged."""
    text = raw.decode(); found = re.findall(r"20\d\d-\d\d-\d\d(?=T)", text)
    if not found: return raw
    shift = date.today() - timedelta(days=1) - date.fromisoformat(max(found))
    return re.sub(r"20\d\d-\d\d-\d\d(?=T)", lambda m: (date.fromisoformat(m[0]) + shift).isoformat(), text).encode()


async def seed_for_email(email: str) -> None:
    from .db import close_pool, open_pool
    await open_pool()
    try:
        async with system_tx() as c: m = await one(c, "select org_id::text o, user_id::text u from app.member_by_email(%s)", [email])
        if not m: raise SystemExit("No member has that email address")
        await seed(m["o"], m["u"]); print("Demonstration data loaded. The worker will process the sample logs and capture.")
    finally: await close_pool()


async def seed(org: str, user: str) -> None:
    from .automation import enqueue
    from .engines.msft import build_dashboard, synthetic_tenant
    from .engines.samples import build_sample
    from .worker import store
    today, now = date.today(), datetime.now(UTC)
    d = lambda n: today + timedelta(days=n)
    async with system_tx(user) as c:
        async def add(table: str, **v: Any) -> Any:
            v = {"org_id": org, "created_by": user, "is_demo": True, **{k: json.dumps(x, default=str) if isinstance(x, dict) else x for k, x in v.items()}}
            return (await one(c, insert_sql(table, v), v))["id"]
        async def upload(data: bytes, name: str, purpose: str) -> Any:
            fid = await store(c, org, data, name, "application/octet-stream", purpose, user); await c.execute("update files set is_demo=true where id=%s", [fid]); return fid

        client = await add("clients", name="Harrow & Finch Ltd (demo)", contact_name="Robin Ashdown", contact_email="security@harrowfinch.example", notes="Fictional organisation.")
        project = await add("projects", name="Annual assurance programme (demo)", description="Assessments and follow-up for a fictional client.")
        eng = await add("engagements", client_id=client, project_id=project, name="Harrow & Finch infrastructure assessment", kind="assessment", status="reporting", starts_on=d(-28), ends_on=d(7),
                        objectives="Review the exposure of the corporate network, identity platform and file services, and give the board a prioritised plan.", rules_of_engagement="Work only on listed assets, 08:00 to 18:00 on weekdays. Stop and call the IT manager if a service degrades. No denial-of-service testing. No access to payroll data.",
                        executive_summary="Harrow & Finch has sound foundations but two weaknesses need action this month: remote administration that relies on a password alone, and a file server that no longer receives updates. Fixing those two removes the most likely route to a serious incident.")
        web = await add("engagements", client_id=client, project_id=project, name="Customer portal review", kind="penetration_test", status="complete", methodology="owasp_wstg", starts_on=d(-70), ends_on=d(-50), objectives="Assess the customer portal before its spring release.")
        for e in (eng, web): await add("authorisations", engagement_id=e, signatory_name="Robin Ashdown", signatory_role="Chief Operating Officer", reference="HF-SEC-014", signed_on=d(-75), valid_from=d(-74), valid_to=d(30), notes="Demonstration record. No real document exists.")
        assets = [await add("assets", engagement_id=e, name=n, kind=k, identifier=i, scope=s, criticality=cr, owner=o) for e, n, k, i, s, cr, o in [
            (eng, "VPN-EDGE-01", "network", "198.51.100.10", "in_scope", "critical", "Infrastructure"), (eng, "FS-02", "host", "192.0.2.24", "in_scope", "high", "Infrastructure"), (eng, "Finance laptops", "host", "192.0.2.64/27", "in_scope", "medium", "Service desk"),
            (web, "Customer portal", "web_application", "portal.harrowfinch.example", "in_scope", "high", "Digital"), (eng, "Microsoft 365 tenant", "cloud", "harrowfinch.example", "in_scope", "high", "Infrastructure"), (eng, "Payroll service", "cloud", "payroll.example", "excluded", "high", "Finance")]]
        from .checklists import PTES, WSTG
        for e, tpl, done in ((eng, PTES, 17), (web, WSTG, 99)):
            for i, (p, t) in enumerate((p, t) for p, items in tpl for t in items): await add("checklist_items", engagement_id=e, phase=p, title=t, position=i, status="done" if i < done else "in_progress" if i < done + 2 else "todo")
        ids = []
        for t, sev, vec, st, ago, due, fixed, ai, cat, desc, imp, rec in FINDINGS:
            ids.append(await add("findings", engagement_id=web if ai == 3 else eng, asset_id=assets[ai], title=t, severity=sev, cvss_vector=V[vec] if vec else None, cvss_score=score(V[vec]) if vec else None, status=st, category=cat, description=desc, impact=imp, recommendation=rec,
                                 found_on=d(-ago), due_on=d(due) if due is not None else None, remediated_on=d(-fixed) if fixed else None))
        for i in (3, 4, 5): await add("retests", finding_id=ids[i], tested_on=d(-22), result="resolved", notes="Original steps repeated. The weakness is no longer present.")

        inc = await add("incidents", title="Unusual sign-ins to a finance mailbox", category="identity", severity="high", priority="p2", status="investigating", detected_at=now - timedelta(days=2, hours=5), description="Sign-in activity for one finance account does not match its usual pattern. Compromise has not been confirmed.")
        for h, k, t, x in [(53, "alert", "Repeated sign-in failures followed by a success", "Raised by a detection rule on the imported sign-in log."), (52, "action", "Account sessions revoked and password reset", "Carried out by the service desk after speaking to the account holder by phone."), (50, "observation", "Successful sign-in used an unfamiliar country", "The account holder says they were not travelling. A VPN has not been ruled out."), (47, "decision", "Treat as suspected compromise until the mailbox audit is reviewed", "Agreed with the IT manager."), (26, "communication", "Finance director briefed", "Told what is known, what is not and when to expect the next update.")]:
            await add("incident_events", incident_id=inc, occurred_at=now - timedelta(hours=h), kind=k, title=t, detail=x, source="Demonstration")
        old = await add("incidents", title="Phishing message reported by reception", category="phishing", severity="low", priority="p4", status="closed", detected_at=now - timedelta(days=34), resolved_at=now - timedelta(days=33), resolution="Message removed from 11 mailboxes. Nobody had opened the link.", review_what_happened="A lookalike delivery notice reached 11 people. One reported it within four minutes.", review_went_well="Reporting was quick and the runbook was followed.", review_improve="Add the sender pattern to mail filtering sooner.", review_completed_at=now - timedelta(days=30))
        await add("incident_events", incident_id=old, occurred_at=now - timedelta(days=34), kind="observation", title="Message reported", detail="Reported with the mail client’s report button.", source="Demonstration")
        for t, sev, cat, st, ago in [("Malware blocked on a sales laptop", "medium", "malware", "resolved", 48), ("File server unavailable after update", "medium", "availability", "closed", 61), ("USB storage used against policy", "low", "policy", "new", 4)]:
            await add("incidents", title=t, severity=sev, category=cat, status=st, priority="p3", detected_at=now - timedelta(days=ago), resolved_at=now - timedelta(days=ago - 1) if st in ("resolved", "closed") else None, description="Demonstration incident.")
        for t, due, pr, st, link in [("Confirm VPN administration restriction with the client", -1, "high", "doing", {"finding_id": ids[0]}), ("Review mailbox audit log for the finance account", 0, "high", "todo", {"incident_id": inc}), ("Peer review the infrastructure report", 3, "medium", "review", {"engagement_id": eng}), ("Book portal retest", 12, "low", "todo", {"engagement_id": web}), ("Archive signed authorisation", -9, "medium", "done", {"engagement_id": eng})]:
            await add("tasks", title=t, due_on=d(due), priority=pr, status=st, **link)
        for t, l_, i, tr, pl, st, cat in [("Ransomware disrupts order processing", 3, 5, "mitigate", "Immutable backups by the end of the quarter, then a restore test.", "open", "Resilience"), ("Supplier account compromise", 3, 4, "mitigate", "Require MFA for supplier access and review it quarterly.", "open", "Third parties"), ("Loss of the only firewall administrator", 2, 4, "mitigate", "Cross-train a second engineer.", "open", "People"), ("Laptop theft exposes customer data", 2, 3, "accept", "Full-disk encryption is in place and checked monthly.", "treated", "Endpoint")]:
            await add("risks", title=t, likelihood=l_, impact=i, treatment=tr, treatment_plan=pl, status=st, category=cat, owner="IT manager", review_on=d(45))

        case = await add("cases", title="Finance mailbox investigation", description="Material collected for the unusual sign-in incident.", lead_name="Demonstration analyst", retention_until=d(365))
        for t, name, sample, note in [("Entra sign-in log export", "signins.json", "entra", "Exported from the tenant’s sign-in log."), ("Packet capture from FS-02", "fs02.pcap", "pcap", "Fifteen-minute capture taken from the switch mirror port.")]:
            raw = build_sample(NAMES[sample]); raw = raw if sample == "pcap" else recent(raw); fid = await upload(raw, name, "evidence"); digest = (await one(c, "select sha256 from files where id=%s", [fid]))["sha256"]
            ev = await add("evidence", title=t, description=note, case_id=case, incident_id=inc, file_id=fid, sha256=digest, collected_by="Demonstration analyst", source_location="Harrow & Finch (fictional)", collected_at=now - timedelta(days=2))
            for a, to, r in [("collected", "Demonstration analyst", note), ("registered", "BLACKFORGE evidence store", "Hash recorded at upload")]: await c.execute("insert into custody_events (org_id, evidence_id, actor_id, action, to_party, reason, sha256) values (%s,%s,%s,%s,%s,%s,%s)", [org, ev, user, a, to, r, digest if a == "registered" else None])

        folder = await add("kb_folders", name="Runbooks (demo)")
        for t, k, tags, body in [
            ("Suspicious sign-in runbook", "investigation", ["identity", "runbook"], "## Purpose\nDecide whether unusual sign-in activity needs an incident.\n\n## Steps\n1. Confirm the account and time zone.\n2. Compare the address, device and app with the last 30 days.\n3. Contact the account holder by phone, not email.\n4. Revoke sessions if the activity cannot be explained.\n\n> An unfamiliar country is a reason to look, not proof. Check for VPN use.\n\nSee [[Conditional Access]] and [[Evidence handling checklist]]."),
            ("Evidence handling checklist", "template", ["evidence", "runbook"], "- [ ] Record who collected it, when and from where\n- [ ] Hash the original before opening it\n- [ ] Work on a copy\n- [ ] Log every handover"),
            ("Conditional Access", "glossary", ["identity"], "Microsoft Entra policies that decide whether a sign-in is allowed, blocked or asked for more proof, based on user, device, location and risk."),
            ("Get recent sign-in failures", "command", ["powershell", "identity"], "Reads the Security log on the local computer. It changes nothing.\n\n```powershell\nGet-WinEvent -FilterHashtable @{LogName='Security'; Id=4625; StartTime=(Get-Date).AddDays(-1)} |\n  Select-Object TimeCreated, @{n='Account';e={$_.Properties[5].Value}}\n```\n\nNeeds an elevated session."),
        ]: await add("kb_articles", folder_id=folder, title=t, kind=k, tags=tags, body=body)
        # Links resolve on save, so touch the articles once all titles exist.
        await c.execute("update kb_articles set body=body where org_id=%s and is_demo", [org])
        for n, v, ver in [("Windows Server", "Microsoft", "2022"), ("Exchange Server", "Microsoft", "SE"), ("FortiOS", "Fortinet", "7.4")]: await add("software_inventory", name=n, vendor=v, version=ver, notes="Demonstration inventory")
        t = synthetic_tenant(7, reference_time=now); await add("msft_snapshots", label=t.label, origin="synthetic", data=build_dashboard(t.reports, now=now, synthetic=True, label=t.label).model_dump(mode="json"))
        for label, key, name in [("Tenant sign-ins (sample)", "entra", "entra-signins.json"), ("FS-02 security log (sample)", "windows", "fs02-security.xml")]:
            fid = await upload(recent(build_sample(NAMES[key])), name, "log"); iid = await add("log_imports", name=label, file_id=fid); await enqueue(c, org, "import_logs", {"import_id": iid}, by=user)
        fid = await upload(build_sample(NAMES["pcap"]), "sample-traffic.pcap", "capture"); cid = await add("captures", name="FS-02 traffic (sample)", file_id=fid, description="Generated packets using reserved addresses."); await enqueue(c, org, "analyse_capture", {"capture_id": cid}, by=user)


NAMES = {"entra": "entra_signin_json", "windows": "windows_xml", "pcap": "pcap"}
ORDER = ["tasks", "retests", "alerts", "log_imports", "captures", "incident_events", "evidence_links", "evidence", "cases", "incidents", "findings", "assets", "checklist_items", "authorisations", "engagements", "projects", "clients", "risks", "kb_articles", "kb_folders", "software_inventory", "msft_snapshots"]


async def remove(org: str, user: str) -> None:
    """Deletes only rows marked as demonstration data."""
    async with system_tx(user) as c:
        for t in ORDER: await c.execute(sql.SQL("delete from public.{} where org_id=%s and is_demo").format(sql.Identifier(t)), [org])
        keys = await many(c, "delete from files where org_id=%s and is_demo returning storage_key", [org])
    for k in keys: await storage().delete(k["storage_key"])
