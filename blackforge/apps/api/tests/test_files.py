import hashlib

import psycopg
import pytest

from blackforge.db import one, system_tx


async def test_upload_download_round_trip(owner):
    data = b"line one\nline two\n"; f = await owner.upload(data, "../../etc/notes.txt")
    assert f["sha256"] == hashlib.sha256(data).hexdigest() and "/" not in f["original_name"]
    url = (await owner.post(f"/files/{f['id']}/link", expect=200))["url"]; r = await owner.http.get("/v1" + url.split("/v1", 1)[1], headers={"authorization": ""})
    assert r.content == data and r.headers["content-disposition"].startswith("attachment") and r.headers["x-content-type-options"] == "nosniff" and r.headers["content-type"] == "application/octet-stream"
    assert (await owner.http.get("/v1" + url.split("/v1", 1)[1] + "x")).status_code == 403
    assert (await owner.http.get("/v1/files/download", params={"token": f["ticket"]})).status_code == 403  # an upload ticket is not a download link


async def test_upload_limits(owner):
    await owner.post("/files/tickets", {"name": "a.exe", "size": 5}, 422); await owner.post("/files/tickets", {"name": "a.txt", "size": 10**9}, 413); await owner.upload(b"MZ not a pdf", "a.pdf", expect=422)
    t = await owner.post("/files/tickets", {"name": "a.txt", "size": 5}); put = lambda d: owner.http.put("/v1/files/upload", content=d, headers={"x-upload-ticket": t["token"]})
    assert (await put(b"much longer than promised")).status_code == 413 and (await put(b"12345")).status_code == 201 and (await put(b"12345")).status_code == 409


async def test_evidence_lifecycle(owner):
    from blackforge.storage import storage
    c_ = await owner.post("/cases", {"title": "Case"}); assert c_["reference"].startswith("CASE-")
    f = await owner.upload(b"original bytes", "disk.bin", "evidence"); await owner.post("/evidence", {"title": "x", "file_id": f["id"], "expected_sha256": "0" * 64}, 409)
    e = await owner.post("/evidence", {"title": "Disk", "file_id": f["id"], "case_id": c_["id"], "collected_by": "A. Analyst", "retention_until": "2999-01-01"}); assert e["sha256"] == f["sha256"]
    await owner.post("/evidence", {"title": "again", "file_id": f["id"]}, 409)
    d = await owner.post("/evidence", {"title": "Working copy", "parent_id": e["id"]}); assert d["kind"] == "derived"; assert (await owner.get(f"/evidence/{e['id']}/links"))["items"][0]["relationship"] == "derived_from"
    assert (await owner.post(f"/evidence/{e['id']}/verify", expect=200))["ok"] is True
    await owner.post(f"/evidence/{e['id']}/custody", {"action": "transferred", "reason": "handover"}, 422); await owner.post(f"/evidence/{e['id']}/custody", {"action": "transferred", "from_party": "A", "to_party": "B", "reason": "handover"})
    assert [x["action"] for x in (await owner.get(f"/evidence/{e['id']}/custody"))["items"]] == ["collected", "registered", "verified", "transferred"]
    # Neither the API nor direct SQL can rewrite or remove it.
    await owner.call("DELETE", f"/evidence/{e['id']}", 405); await owner.delete(f"/files/{f['id']}", 409); await owner.delete(f"/cases/{c_['id']}", 409); await owner.patch(f"/evidence/{e['id']}", {"sha256": "0" * 64}, 422)
    for q in ("update evidence set sha256=repeat('0',64) where id=%s", "delete from evidence where id=%s", "delete from custody_events where evidence_id=%s"):
        with pytest.raises(psycopg.errors.RestrictViolation):
            async with system_tx() as c: await c.execute(q, [e["id"]])
    await owner.post(f"/evidence/{e['id']}/dispose", {"reason": "done", "confirm": e["reference"]}, 409)  # retention
    async with system_tx() as c: key = (await one(c, "select storage_key from files where id=%s", [f["id"]]))["storage_key"]
    p = storage()._p(key); p.chmod(0o600); p.write_bytes(b"altered bytes!"); assert (await owner.post(f"/evidence/{e['id']}/verify", expect=200))["ok"] is False
    assert any("integrity" in n["title"] for n in (await owner.get("/notifications"))["items"])
    await owner.patch(f"/evidence/{e['id']}", {"retention_until": "2020-01-01", "legal_hold": True}); await owner.post(f"/evidence/{e['id']}/dispose", {"reason": "done", "confirm": e["reference"]}, 409)
    await owner.patch(f"/evidence/{e['id']}", {"legal_hold": False}); await owner.patch(f"/cases/{c_['id']}", {"retention_until": "2999-01-01"}); await owner.post(f"/evidence/{e['id']}/dispose", {"reason": "done", "confirm": e["reference"]}, 409); await owner.patch(f"/cases/{c_['id']}", {"retention_until": None})
    await owner.post(f"/evidence/{e['id']}/dispose", {"reason": "done", "confirm": e["reference"]}, 200); await owner.patch(f"/evidence/{e['id']}", {"title": "x"}, 409)
    assert not p.exists() and (await owner.get(f"/evidence/{e['id']}"))["sha256"] == f["sha256"]
