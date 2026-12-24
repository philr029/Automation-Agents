import { asService } from "@/lib/db";
export const dynamic = "force-dynamic";
export async function GET() { try { await asService((q) => q("select 1")); return Response.json({ ok: true }); } catch { return Response.json({ ok: false }, { status: 503 }); } }
