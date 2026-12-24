import { uploadRoute } from "@/lib/upload-route";
import { savePart } from "@/lib/uploads";
export const PUT = async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params, n = new URL(req.url).searchParams.get("part") ?? "";
  return uploadRoute(req, async (ctx) => { await savePart(ctx, id, /^\d{1,2}$/.test(n) ? Number(n) : -1, req.body); return {}; });
};
