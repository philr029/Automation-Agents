import json

import pytest

from blackforge.cvss import score
from blackforge.db import many, one, system_tx


@pytest.mark.parametrize(("vector", "want"), [("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", 9.8), ("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H", 10.0), ("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N", 6.1), ("CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H", 7.8), ("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N", 0.0)])
def test_cvss(vector, want): assert float(score(vector)) == want


async def test_engagement_needs_authorisation(owner):
    e = await owner.post("/engagements", {"name": "Assessment"}); await owner.post("/engagements", {"name": "x", "status": "active"}, 409); await owner.patch(f"/engagements/{e['id']}", {"status": "active"}, 409)
    await owner.post("/authorisations", {"engagement_id": e["id"], "signatory_name": "Expired", "signed_on": "2020-01-01", "valid_from": "2020-01-01", "valid_to": "2020-02-01"}); await owner.patch(f"/engagements/{e['id']}", {"status": "active"}, 409)
    await owner.post("/authorisations", {"engagement_id": e["id"], "signatory_name": "Valid", "signed_on": "2020-01-01", "valid_from": "2020-01-01", "valid_to": "2999-01-01"}); assert (await owner.patch(f"/engagements/{e['id']}", {"status": "active"}))["status"] == "active"
    n = (await owner.post(f"/engagements/{e['id']}/checklist", {"template": "ptes"}))["added"]; await owner.post(f"/engagements/{e['id']}/checklist", {"template": "ptes"}); assert (await owner.get(f"/checklist?engagement_id={e['id']}"))["total"] == n; assert n and (await owner.post(f"/engagements/{e['id']}/checklist", {"template": "ptes"}))["added"] == 0; await owner.post("/clients", {"name": "x" * 201}, 422)
    f = await owner.post("/findings", {"title": "A", "engagement_id": e["id"], "cvss_vector": "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"}); assert float(f["cvss_score"]) == 9.8
    await owner.post("/findings", {"title": "A", "cvss_vector": "nonsense"}, 422); await owner.post("/findings", {"title": "A", "cvss_score": 3}, 422); await owner.post("/findings", {"title": "   "}, 422)
    assert (await owner.post(f"/engagements/{e['id']}/findings/import", {"items": [{"title": "Imported", "severity": "low"}]}))["imported"] == 1
    g = await owner.get(f"/findings?engagement_id={e['id']}&severity=low,medium"); assert g["total"] == 2 and g["items"][0]["engagement_name"] == "Assessment"; await owner.get("/findings?org_id=x", 422)


async def test_logs_become_alerts_and_an_incident(owner, drain):
    from blackforge.engines.samples import build_sample
    for sample, name, fmt in (("entra_signin_json", "s.json", "auto"), ("windows_evtx", "w.evtx", "windows_evtx")):
        f = await owner.upload(build_sample(sample), name, "log"); i = await owner.post("/log-imports", {"file_id": f["id"], "name": sample, "format": fmt}, 202); await drain(); row = await owner.get(f"/log-imports/{i['id']}"); assert row["status"] == "complete" and row["event_count"], row
    ev = await owner.get(f"/log-events?import_id={i['id']}&limit=5"); assert ev["total"] == row["event_count"]; assert (await owner.get(f"/log-events/timeline?import_id={i['id']}"))["items"]
    alerts = (await owner.get("/alerts?status=new"))["items"]; assert alerts and all(a["confidence_reason"] and a["evidence"] for a in alerts)
    r = await owner.post(f"/alerts/{alerts[0]['id']}/escalate", {}); await owner.post(f"/alerts/{alerts[0]['id']}/escalate", {}, 409); assert (await owner.get(f"/incident-events?incident_id={r['incident_id']}"))["total"] == 1
    assert len((await owner.get("/rules"))["items"]) >= 10 and (await owner.get("/entity-map"))["edges"]


async def test_incident_rules_and_note_cleanup(owner, drain):
    i = await owner.post("/incidents", {"title": "A"}); url = f"/incidents/{i['id']}"; assert i["resolved_at"] is None
    first = (await owner.patch(url, {"status": "resolved"}))["resolved_at"]; assert first and (await owner.patch(url, {"status": "closed"}))["resolved_at"] == first
    assert (await owner.patch(url, {"status": "investigating"}))["resolved_at"] is None; await owner.patch(url, {"detected_at": None}, 422)
    other = await owner.post("/incidents", {"title": "B"})
    for x in (i, other): await owner.post("/notes", {"entity_type": "incident", "entity_id": x["id"], "body": "note"})
    await owner.delete(url); left = (await owner.get("/notes?entity_type=incident"))["items"]; assert [n["entity_id"] for n in left] == [other["id"]]
    assert (await owner.get("/alerts?severity=high&confidence=low&rule_id=x"))["total"] == 0; await owner.get("/findings?rule_id=x", 422)


async def test_bad_log_and_capture_fail_clearly(owner, drain):
    f = await owner.upload(b"ElfFile\x00garbage", "x.evtx", "log"); i = await owner.post("/log-imports", {"file_id": f["id"], "name": "bad", "format": "windows_evtx"}, 202)
    f = await owner.upload(b"not a capture at all, sorry", "x.pcap", "capture"); c_ = await owner.post("/captures", {"file_id": f["id"], "name": "bad"}, 202); await drain()
    assert (await owner.get(f"/log-imports/{i['id']}"))["status"] == "failed"; bad = await owner.get(f"/captures/{c_['id']}"); assert bad["status"] == "failed" and bad["error"]


async def test_capture(owner, drain):
    from blackforge.engines.samples import build_sample
    f = await owner.upload(build_sample("pcap"), "t.pcap", "capture"); c_ = await owner.post("/captures", {"file_id": f["id"], "name": "T"}, 202); await drain(); c_ = await owner.get(f"/captures/{c_['id']}"); assert c_["summary"]["packets"] == len(c_["packets"]) and c_["summary"]["dns_queries"]
    assert "packets" not in (await owner.get("/captures"))["items"][0]


async def test_reports_in_every_format(owner, drain):
    e = await owner.post("/engagements", {"name": "Réport <b>&"}); await owner.post("/findings", {"title": "=cmd()|x <script>", "engagement_id": e["id"], "description": "- a\n- b\n\n**bold** & <i>", "severity": "critical"}); inc = await owner.post("/incidents", {"title": "I"}); k = await owner.post("/cases", {"title": "K"}); s = await owner.post("/microsoft/synthetic")
    subject = {"engagement": e["id"], "incident": inc["id"], "case": k["id"], "snapshot": s["id"]}; ids = []
    for t in (await owner.get("/reports/templates"))["items"]:
        body = {"title": t["name"], "template": t["key"], "subject_id": subject.get(t["needs"])}; assert (await owner.get("/reports/preview", params={k: v for k, v in {"template": t["key"], "subject_id": body["subject_id"]}.items() if v}))["sections"]
        for fmt in ("pdf", "docx", "csv", "json"): ids.append(((await owner.post("/reports", {**body, "format": fmt}, 202))["id"], fmt))
    await owner.post("/reports", {"title": "x", "template": "incident"}, 422); await drain(); rows = {r["id"]: r for r in (await owner.get("/reports"))["items"]}
    for id, fmt in ids:
        assert rows[id]["status"] == "complete", rows[id]; url = (await owner.post(f"/files/{rows[id]['file_id']}/link", expect=200))["url"]; data = (await owner.http.get("/v1" + url.split("/v1", 1)[1])).content
        assert data.startswith({"pdf": b"%PDF", "docx": b"PK", "csv": b"", "json": b"{"}[fmt]) and len(data) > 100
        if fmt == "csv": assert not any(cell.startswith("=") for line in data.decode("utf-8-sig").splitlines() for cell in line.replace('"', "").split(",")) and ",'," not in data.decode()


async def test_knowledge_base(owner):
    a = await owner.post("/kb/articles", {"title": "Lockouts", "body": "See [[Kerberos basics]]"}); b = await owner.post("/kb/articles", {"title": "Kerberos basics", "body": "tickets", "tags": ["auth"]}); back = f"/kb/articles/{b['id']}/context"; assert len((await owner.get(back))["backlinks"]) == 1
    await owner.patch(f"/kb/articles/{b['id']}", {"title": "Renamed"}); assert not (await owner.get(back))["backlinks"]; await owner.patch(f"/kb/articles/{b['id']}", {"title": "Kerberos basics"}); await owner.patch(f"/kb/articles/{a['id']}", {"body": "Now see [[kerberos basics]]."})
    assert [x["title"] for x in (await owner.get(f"/kb/articles/{b['id']}/context"))["backlinks"]] == ["Lockouts"]; c_ = await owner.get(f"/kb/articles/{a['id']}/context"); assert c_["versions"][0]["version"] == 1 and (await owner.get(f"/kb/articles/{a['id']}/versions/1"))["body"].startswith("See")
    assert (await owner.get("/kb/search?q=tickets"))["items"][0]["title"] == "Kerberos basics" and (await owner.get("/kb/search?tag=auth"))["items"]


async def test_deleting_a_record_removes_its_files_but_not_evidence(owner):
    from blackforge.storage import storage
    f = await owner.post("/findings", {"title": "A"}); up = []
    for purpose in ("attachment", "evidence"):
        t = await owner.post("/files/tickets", {"name": "a.txt", "size": 5, "purpose": purpose, "entity_type": "finding", "entity_id": f["id"]}); up.append((await owner.http.put("/v1/files/upload", content=b"hello", headers={"x-upload-ticket": t["token"], "authorization": ""})).json()["id"])
    async with system_tx() as c: keys = [(await one(c, "select storage_key k from files where id=%s", [x]))["k"] for x in up]
    await owner.delete(f"/findings/{f['id']}"); assert [x["id"] for x in (await owner.get(f"/files?entity_type=finding&entity_id={f['id']}"))["items"]] == [up[1]]
    root = storage().root; assert not (root / keys[0]).exists() and (root / keys[1]).exists()
    e = await owner.post("/engagements", {"name": "E"}); f = await owner.post("/findings", {"title": "Child", "engagement_id": e["id"]}); t = await owner.post("/files/tickets", {"name": "a.txt", "size": 5, "purpose": "attachment", "entity_type": "finding", "entity_id": f["id"]}); await owner.http.put("/v1/files/upload", content=b"hello", headers={"x-upload-ticket": t["token"], "authorization": ""})
    await owner.delete(f"/engagements/{e['id']}"); assert not (await owner.get(f"/files?entity_type=finding&entity_id={f['id']}"))["items"]


async def test_learning(owner, stranger):
    p = (await owner.get("/learn/paths"))["items"]; assert len(p) == 19; path = await owner.get(f"/learn/paths/{p[0]['slug']}"); slug = path["lessons"][0]["slug"]; base = f"/learn/paths/{p[0]['slug']}/lessons/{slug}"; les = await owner.get(base)
    assert "answer" not in json.dumps([list(q) for q in les["questions"]]); await owner.post(f"{base}/complete", expect=409)
    async with system_tx() as c: key = {r["question_id"]: r["answer"] for r in await many(c, "select * from question_answers")}
    for q in les["questions"]:
        assert (await owner.post(f"/learn/questions/{q['id']}/answer", {"chosen": key[q["id"]]}, 200))["xp"] == 5; assert (await owner.post(f"/learn/questions/{q['id']}/answer", {"chosen": key[q["id"]]}, 200))["xp"] == 0
    done = await owner.post(f"{base}/complete", expect=200); assert done["xp"] and done["achievements"][0]["key"] == "first_lesson" and not (await owner.post(f"{base}/complete", expect=200))["xp"]
    card = (await owner.get("/learn/flashcards/due"))["items"][0]; assert (await owner.post(f"/learn/flashcards/{card['id']}/review", {"grade": 2}, 200))["interval_days"] == 1; assert card["id"] not in [x["id"] for x in (await owner.get("/learn/flashcards/due"))["items"]]
    s = await owner.get("/learn/summary"); assert s["totals"]["cards_due"] == len((await owner.get("/learn/flashcards/due"))["items"]); assert s["streak"] == 1 and s["xp"] > 0; assert (await stranger.get("/learn/summary"))["xp"] == 0


async def test_every_lab_can_be_passed_and_hides_answers(owner):
    labs = (await owner.get("/learn/labs"))["items"]; assert len(labs) == 14
    async with system_tx() as c: ans = {r["lab_slug"]: r["answers"] for r in await many(c, "select * from lab_answers")}
    for lab in labs:
        d = await owner.get(f"/learn/labs/{lab['slug']}"); assert not {"answer", "accept", "rubric", "explanation"} & {k for t in d["content"]["tasks"] for k in t}
        good = {t: a["answer"] if a["type"] in ("single", "multi") else a["accept"][0] if a["type"] == "text" else " ".join(r["keywords"][0] for r in a["rubric"]) for t, a in ans[lab["slug"]].items()}
        assert (await owner.post(f"/learn/labs/{lab['slug']}/submit", {"responses": {}}, 200))["score"] == 0; r = await owner.post(f"/learn/labs/{lab['slug']}/submit", {"responses": good}, 200); assert r["score"] == r["max_score"], lab["slug"]


async def test_jobs_schedules_and_workflows(owner, stranger, drain):
    s = await owner.post("/schedules", {"name": "S", "kind": "daily_summary", "cron": "0 8 * * 1-5"}); await owner.post("/schedules", {"name": "S", "kind": "import_logs", "cron": "0 8 * * *"}, 422); await owner.post("/schedules", {"name": "S", "kind": "daily_summary", "cron": "* * * * *"}, 422)
    await owner.post(f"/schedules/{s['id']}/run", expect=202); await owner.post(f"/schedules/{s['id']}/run", expect=409); await drain()
    for kind in ("weekly_learning", "retention_review", "verify_evidence", "health_check"):
        x = await owner.post("/schedules", {"name": kind, "kind": kind, "cron": "0 8 * * 1"}); await owner.post(f"/schedules/{x['id']}/run", expect=202)
    x = await owner.post("/schedules", {"name": "rep", "kind": "scheduled_report", "cron": "0 8 1 * *", "payload": {"template": "executive", "format": "docx"}}); await owner.post(f"/schedules/{x['id']}/run", expect=202); await drain()
    last = {r["id"]: r for r in (await owner.get("/schedules"))["items"]}; assert not [r["last_error"] for r in last.values() if r["last_error"]]; assert last[s["id"]]["last_status"] == "complete" and last[x["id"]]["last_status"] == "complete" and not [r for r in last.values() if r["last_error"]]
    await owner.post("/workflows", {"name": "W", "trigger": "alert.created", "conditions": [{"field": "vendor", "op": "is", "value": "x"}], "actions": [{"kind": "notify"}]}, 422); await owner.post("/workflows", {"name": "W", "trigger": "alert.created", "actions": [{"kind": "run_shell"}]}, 422)
    # Runs one advisory through the default workflow, without the network.
    from blackforge.automation import run_workflows
    await owner.post("/software", {"name": "Exchange Server", "vendor": "Microsoft"})
    async with system_tx() as c:
        a = await one(c, "insert into advisories (source, external_id, title, vendor) values ('msrc','CVE-2099-0001','Exchange Server issue','Microsoft') returning id::text"); ran = await run_workflows(c, owner.org, "advisory.new", {"id": a["id"], "title": "CVE-2099-0001", "matches_inventory": "true"}); assert ran == 1
    assert (await owner.get("/tasks?q=CVE-2099"))["total"] == 1 and (await owner.get("/saved-advisories"))["items"][0]["external_id"] == "CVE-2099-0001" and (await owner.get("/intel/advisories?mine=true"))["total"] == 1 and (await owner.get(f"/intel/advisories/{a['id']}"))["matches"] == ["Exchange Server"]


async def test_failed_job_retries_then_reports(owner, monkeypatch):
    from blackforge import worker
    from blackforge.automation import enqueue
    calls = []
    async def boom(job): calls.append(1); raise RuntimeError("secret detail")
    monkeypatch.setitem(worker.HANDLERS, "health_check", boom)
    async with system_tx() as c: jid = await enqueue(c, owner.org, "health_check", attempts=2)
    for _ in range(3):
        async with system_tx() as c: await c.execute("update jobs set run_at=now() where id=%s", [jid])
        await worker.run_once()
    j = next(x for x in (await owner.get("/jobs"))["items"] if x["id"] == jid); assert j["status"] == "failed" and len(calls) == 2 and "secret" not in j["error"]; await owner.post(f"/jobs/{jid}/retry", expect=200); await owner.post(f"/jobs/{jid}/cancel", expect=200)


async def test_dashboard_and_demo(make_user, drain):
    u = await make_user(); d = await u.get("/dashboard"); assert not d["contains_demo"] and d["figures"]["open_findings"] == 0
    await u.post("/demo", expect=202); await u.post("/demo", expect=409); await drain(); d = await u.get("/dashboard"); assert d["contains_demo"] and d["figures"]["open_findings"] and d["alerts"] and d["traffic"][0]["timeline"]
    mine = await u.post("/findings", {"title": "Real one"}); assert all(r["status"] == "complete" for r in (await u.get("/log-imports"))["items"]); await u.delete("/demo")
    async with system_tx() as c:
        for t in [r["table_name"] for r in await many(c, "select table_name from information_schema.columns where table_schema='public' and column_name='is_demo'")]: assert not await many(c, f"select 1 from public.{t} where org_id=%s and is_demo", [u.org]), t
    assert (await u.get("/findings"))["items"][0]["id"] == mine["id"]
    await u.call("PUT", "/dashboard/layout", 204, json={"widgets": [{"id": "alerts", "size": "l"}]}); assert (await u.get("/dashboard"))["layout"]["widgets"][0]["id"] == "alerts"
