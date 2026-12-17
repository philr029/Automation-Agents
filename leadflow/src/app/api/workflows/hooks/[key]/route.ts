import { getDb } from "@/db/client";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { handleWorkflowHook } from "@/modules/workflows/triggers";

export const dynamic = "force-dynamic";

/** Signed webhook trigger for a production workflow. Authenticated by HMAC signature, not by session. */
export async function POST(req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  const rl = rateLimit(`wfh:${key}:${clientIp(req.headers)}`, 60, 60_000);
  if (!rl.ok) return Response.json({ error: "rate limited" }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  if (Number(req.headers.get("content-length") ?? 0) > 256 * 1024) return Response.json({ error: "payload too large" }, { status: 413 });
  const r = await handleWorkflowHook(await getDb(), key, { rawBody: await req.text(), headers: req.headers });
  return Response.json(r.body, { status: r.status });
}
