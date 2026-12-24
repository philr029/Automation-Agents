import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { asService, asUser } from "../../src/lib/db";
import { eraseOrganisations } from "../../src/lib/erase";
import { resetDemo, seedReference } from "../../src/lib/seed";
import { getObject, storeFile } from "../../src/lib/storage";
import { formFile, purgeUploads, savePart, startUpload } from "../../src/lib/uploads";
import { MAX_FILE, PART } from "../../src/lib/upload-limits";

let org = "", me = { userId: "", orgId: "" }, colleague = me, employee = me;
beforeAll(async () => {
  await asService(seedReference); await resetDemo(); org = (await asService((q) => q("select id from organisations where slug = 'harbourline'")))[0]!.id;
  const id = async (e: string) => (await asService((q) => q("select id from users where email = $1", [e])))[0]!.id as string;
  employee = { userId: await id("employee@harbourline.example"), orgId: org }; me = { userId: await id("compliance@harbourline.example"), orgId: org }; colleague = { userId: await id("admin@harbourline.example"), orgId: org };
}, 60_000);
const stream = (b: Uint8Array) => new Blob([new Uint8Array(b)]).stream() as ReadableStream<Uint8Array>;
const pdf = (n: number) => Buffer.concat([Buffer.from("%PDF-1.4\n"), randomBytes(n - 9)]);
const form = (id: string) => { const f = new FormData(); f.set("file_upload", id); return f; };
const parts = (id: string) => asService((q) => q<{ storage_key: string }>("select storage_key from upload_parts where upload_id = $1 order by n", [id]));
async function send(data: Buffer, name = "big.pdf", order = [0, 1]) { const id = await startUpload(me, name, data.length); for (const n of order) await savePart(me, id, n, stream(data.subarray(n * PART, (n + 1) * PART))); return id; }

describe("uploads in parts", () => {
  it("joins parts in order whatever order they arrive, ignores repeats, then removes them", async () => {
    const data = pdf(PART + 1000), id = await send(data, "big.pdf", [1, 0, 1]), keys = await parts(id); expect(keys).toHaveLength(2);
    const up = await formFile(me, form(id)); expect(up.file!.name).toBe("big.pdf"); expect(Buffer.from(await up.file!.arrayBuffer()).equals(data)).toBe(true);
    await up.done(); expect(await parts(id)).toEqual([]); for (const k of keys) await expect(getObject(k.storage_key)).rejects.toThrow(); await expect(formFile(me, form(id))).rejects.toThrow(/expired/);
  });
  it("refuses files that are too large, empty or the wrong kind before anything is sent", async () => {
    for (const [n, s] of [["a.pdf", MAX_FILE + 1], ["a.pdf", 0], ["a.pdf", 1.5], ["a.exe", 10], ["constructor", 10], ["", 10], [null, 10]] as const) await expect(startUpload(me, n, s), `${n} ${s}`).rejects.toThrow();
  });
  it("cannot be started by people who may not add files", async () => { await expect(startUpload(employee, "a.pdf", 10)).rejects.toThrow(/row-level security/); });
  it("refuses parts that are short, long or not expected, and forms sent too early", async () => {
    const id = await startUpload(me, "a.pdf", PART + 10);
    for (const [n, size] of [[0, PART - 1], [0, PART + 1], [1, 11], [1, 9], [2, 1], [-1, 1], [0.5, 1]] as const) await expect(savePart(me, id, n, stream(Buffer.alloc(size))), `${n} ${size}`).rejects.toThrow();
    expect(await parts(id)).toEqual([]); await savePart(me, id, 1, stream(Buffer.alloc(10))); await expect(formFile(me, form(id))).rejects.toThrow(/did not finish/);
  });
  it("still checks the contents of the joined file", async () => {
    const up = await formFile(me, form(await send(randomBytes(PART + 5)))); await expect(asUser(colleague, (q) => storeFile(q, org, colleague.userId, up.file!))).rejects.toThrow(/must match/);
  });
  it("is private to the person who started it, and to the organisation they were in", async () => {
    const id = await send(pdf(PART + 1)), other = (await asService((q) => q("select id from organisations where id <> $1 limit 1", [org])))[0]?.id ?? "00000000-0000-4000-8000-000000000000";
    for (const c of [colleague, { ...me, orgId: other }]) { await expect(formFile(c, form(id))).rejects.toThrow(/expired/); await expect(savePart(c, id, 0, stream(Buffer.alloc(PART)))).rejects.toThrow(/expired/); expect(await asUser(c, (q) => q("select * from upload_parts where upload_id = $1", [id]))).toEqual([]); }
    await expect(asUser(colleague, (q) => q("insert into upload_parts (upload_id, org_id, n, storage_key) values ($1,$2,5,'x')", [id, org]))).rejects.toThrow(/row-level security/);
    await expect(asUser(me, (q) => q("insert into uploads (org_id, user_id, name, size) values ($1,$2,'a.pdf',1)", [org, colleague.userId]))).rejects.toThrow(/row-level security/);
    await expect(formFile(me, form("../../etc/passwd"))).rejects.toThrow(/expired/);
  });
  it("removes abandoned uploads after a day, and keeps newer ones", async () => {
    const old = await send(pdf(PART + 1)), recent = await send(pdf(PART + 1)), keys = await parts(old); await asService((q) => q("update uploads set created_at = now() - interval '25 hours' where id = $1", [old]));
    expect(await purgeUploads()).toBeGreaterThan(0); expect(await parts(old)).toEqual([]); for (const k of keys) await expect(getObject(k.storage_key)).rejects.toThrow(); expect(await parts(recent)).toHaveLength(2);
  });
  it("includes unfinished parts when an organisation is erased", async () => {
    const id = await send(pdf(PART + 1)), keys = (await parts(id)).map((p) => p.storage_key); let erased: string[] = [];
    await asService(async (q) => { erased = await eraseOrganisations(q, [org], false); throw new Error("undo"); }).catch((e) => { if (e.message !== "undo") throw e; }); expect(erased).toEqual(expect.arrayContaining(keys));
  });
});
