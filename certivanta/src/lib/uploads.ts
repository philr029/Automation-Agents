import "server-only";
import { randomUUID } from "node:crypto";
import type { Query } from "./db";
import { asService, asUser, type DbCtx } from "./db";
import { isId, UserError } from "./records";
import { checkName, getObject, putObject, removeObject } from "./storage";
import { MAX_FILE, PART, TOO_BIG } from "./upload-limits";

type Upload = { id: string; name: string; size: number };
const gone = () => new UserError("That upload has expired. Choose the file again.");
const own = async (q: Query, id: string) => { const [u] = isId(id) ? await q<Upload>("select id, name, size from uploads where id = $1", [id]) : []; if (!u) throw gone(); return u; };
const partSize = (u: Upload, n: number) => Math.min(PART, u.size - n * PART);

export async function startUpload(ctx: DbCtx, name: unknown, size: unknown) {
  if (typeof name !== "string" || !name || name.length > 255 || !Number.isInteger(size) || (size as number) < 1) throw new UserError("Choose a file to upload.");
  if ((size as number) > MAX_FILE) throw new UserError(TOO_BIG);
  checkName(name);
  const [u] = await asUser(ctx, (q) => q<{ id: string }>("insert into uploads (org_id, user_id, name, size) values ($1,$2,$3,$4) returning id", [ctx.orgId, ctx.userId, name, size]));
  return u!.id;
}
/** Every part must be exactly the expected size, so the declared total is also the most that can be stored. Sending a part twice is harmless. */
export async function savePart(ctx: DbCtx, id: string, n: number, body: ReadableStream<Uint8Array> | null) {
  const u = await asUser(ctx, (q) => own(q, id)), want = Number.isInteger(n) && n >= 0 ? partSize(u, n) : 0;
  if (want < 1 || !body) throw new UserError("That part of the file was not expected.");
  const chunks: Uint8Array[] = []; let got = 0;
  for await (const c of body as unknown as AsyncIterable<Uint8Array>) { got += c.length; if (got > want) break; chunks.push(c); }
  if (got !== want) throw new UserError("Part of the file did not arrive. Try again.");
  const key = `${ctx.orgId}/${randomUUID()}`; let kept = false;
  await putObject(key, Buffer.concat(chunks), "application/octet-stream");
  try { kept = (await asUser(ctx, (q) => q("insert into upload_parts (upload_id, org_id, n, storage_key) values ($1,$2,$3,$4) on conflict (upload_id, n) do nothing returning n", [id, ctx.orgId, n, key]))).length > 0; }
  finally { if (!kept) await removeObject(key); }
}
/** The file from a form, whether it came with the form or in parts beforehand. Call `done` once the record is saved, to remove the parts. */
export async function formFile(ctx: DbCtx, f: FormData, field = "file"): Promise<{ file: File | null; done: () => Promise<void> }> {
  const v = f.get(field), id = f.get(`${field}_upload`);
  if (typeof id !== "string" || !id) return { file: v instanceof File && v.size ? v : null, done: async () => {} };
  const { u, parts } = await asUser(ctx, async (q) => ({ u: await own(q, id), parts: await q<{ n: number; storage_key: string }>("select n, storage_key from upload_parts where upload_id = $1 order by n", [id]) }));
  if (parts.length !== Math.ceil(u.size / PART)) throw new UserError("The file did not finish uploading. Try again.");
  const data: Buffer[] = []; for (const p of parts) data.push(await getObject(p.storage_key));
  const whole = Buffer.concat(data); if (whole.length !== u.size) throw gone();
  return {
    file: new File([whole], u.name),
    // The record is already saved. If tidying fails, the scheduled job removes what is left.
    done: async () => { try { await asUser(ctx, (q) => q("delete from uploads where id = $1", [id])); for (const p of parts) await removeObject(p.storage_key); } catch (e) { console.error("upload parts were not removed", e); } },
  };
}
/** Removes uploads whose form was never saved. */
export async function purgeUploads() {
  const old = await asService((q) => q<{ id: string; keys: string[] }>("select u.id, coalesce(array_agg(p.storage_key) filter (where p.storage_key is not null), '{}') as keys from uploads u left join upload_parts p on p.upload_id = u.id where u.created_at < now() - interval '1 day' group by u.id limit 500"));
  // Files first: if that fails, the rows stay and the next run tries again.
  for (const u of old) { for (const k of u.keys) await removeObject(k); await asService((q) => q("delete from uploads where id = $1", [u.id])); }
  return old.length;
}
