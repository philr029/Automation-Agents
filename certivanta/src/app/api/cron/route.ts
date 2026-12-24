import { safeEqual } from "@/lib/crypto";
import { deliverOutbox } from "@/lib/email";
import { runScheduled } from "@/lib/workflows";
export const maxDuration = 300;
async function handle(req: Request) { const k = process.env.CRON_SECRET, h = req.headers.get("authorization") ?? ""; if (!k || k.length < 16 || !safeEqual(h, `Bearer ${k}`)) return new Response("Not allowed", { status: 401 }); return Response.json({ ...(await runScheduled()), email: await deliverOutbox() }); }
export { handle as GET, handle as POST };
