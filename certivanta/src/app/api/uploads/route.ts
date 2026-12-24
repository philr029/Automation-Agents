import { rateLimit } from "@/lib/ratelimit";
import { UserError } from "@/lib/records";
import { uploadRoute } from "@/lib/upload-route";
import { startUpload } from "@/lib/uploads";
export const POST = (req: Request) => uploadRoute(req, async (ctx) => {
  await rateLimit(`upload:${ctx.userId}`, 40, 3600);
  const b = await req.json().catch(() => null) as { name?: unknown; size?: unknown } | null; if (!b) throw new UserError("Choose a file to upload.");
  return { id: await startUpload(ctx, b.name, b.size) };
});
