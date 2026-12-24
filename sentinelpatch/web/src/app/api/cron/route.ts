import { safeEqual } from "@/lib/crypto";
import { runAll } from "@/lib/jobs";
export const maxDuration = 300;
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  if (secret.length < 16 || !safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) return Response.json({ error: "Not allowed" }, { status: 401 });
  return Response.json(await runAll());
}
