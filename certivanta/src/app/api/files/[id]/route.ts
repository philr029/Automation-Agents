import { getSession } from "@/lib/auth";
import { dbFor } from "@/lib/auth";
import { isId } from "@/lib/records";
import { checkFileSig, getObject } from "@/lib/storage";
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, u = new URL(req.url), s = await getSession(); if (!s || (s.mfaEnabled && !s.mfaPassed)) return new Response("Sign in first", { status: 401 });
  if (!isId(id) || !checkFileSig(id, s.userId, u.searchParams.get("exp") ?? "0", u.searchParams.get("sig") ?? "")) return new Response("This link has expired. Go back and try again.", { status: 403 });
  const [f] = await dbFor(s, async (q) => { const r = await q("select name, mime, storage_key from files where id = $1", [id]); if (r.length) await q("insert into audit_log (org_id, user_id, actor, action, entity, entity_id) values ($1,$2,$3,'file.downloaded','files',$4)", [s.org!.id, s.userId, s.name, id]); return r; }); if (!f) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(await getObject(f.storage_key)), { headers: { "content-type": f.mime, "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`, "content-security-policy": "default-src 'none'; sandbox" } });
}
