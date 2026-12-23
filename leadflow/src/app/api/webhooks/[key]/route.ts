import { getDb } from "@/db/client";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { handleWebhook } from "@/lib/webhook";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  const rl = rateLimit(`wh:${key}:${clientIp(req.headers)}`, 120, 60_000);
  if (!rl.ok) return Response.json({ error: "rate limited" }, { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } });
  if (Number(req.headers.get("content-length") ?? 0) > 256 * 1024) return Response.json({ error: "payload too large" }, { status: 413 });
  const rawBody = await req.text();
  const r = await handleWebhook(await getDb(), key, { rawBody, headers: req.headers, url: new URL(req.url) });
  return Response.json(r.body, { status: r.status });
}
