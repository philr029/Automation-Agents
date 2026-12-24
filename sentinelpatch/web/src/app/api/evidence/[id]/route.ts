import { dbFor, getSession, needsMfaSetup } from "@/lib/auth";
import { decryptBytes } from "@/lib/crypto";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSession(), { id } = await params;
  if (!s?.org || (s.mfaEnabled && !s.mfaPassed) || needsMfaSetup(s) || !/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const [f] = await dbFor(s, (q) => q("select name, mime, bytes from ce_evidence where id = $1 and org_id = $2", [id, s.org!.id])); if (!f) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(decryptBytes(f.bytes)), { headers: { "content-type": f.mime, "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`, "content-security-policy": "sandbox; default-src 'none'", "cache-control": "private, no-store" } });
}
