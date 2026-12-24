import { and, desc, eq, ilike } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { toCsv } from "@/connectors/loose";
import { can, getUser } from "@/lib/session";
import { audit } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Audit entries as CSV for an auditor. The same filters as the Audit Logs page; newest first, capped at 20,000 rows. */
export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return Response.json({ error: "unauthorised" }, { status: 401 });
  if (!can(user, "audit")) return Response.json({ error: "forbidden" }, { status: 403 });
  const db = await getDb(), sp = new URL(req.url).searchParams, a = schema.auditLog;
  const q = (sp.get("q") ?? "").slice(0, 80), actor = (sp.get("actor") ?? "").slice(0, 120), esc = (s: string) => s.replace(/[\\%_]/g, "\\$&");
  const rows = await db.select().from(a).where(and(q ? ilike(a.action, `%${esc(q)}%`) : undefined, actor ? eq(a.actor, actor) : undefined)).orderBy(desc(a.seq)).limit(20000);
  await audit(db, user.email || user.id, "export.audit_csv", null, { rows: rows.length, q: q || null, actor: actor || null });
  const csv = toCsv(rows.map((r) => ({ seq: r.seq, at: r.at, actor: r.actor, action: r.action, entity_type: r.entityType, entity_id: r.entityId, detail: JSON.stringify(r.detail), hash: r.hash })));
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="leadflow-audit-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" } });
}
