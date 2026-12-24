import { asService } from "@/lib/db";
import { rateLimit } from "@/lib/ratelimit";
import { clientInfo } from "@/lib/auth";
/** Counts a page per day. Stores no address, identifier or cookie. */
export async function POST(req: Request) {
  try {
    if (req.headers.get("sec-fetch-site") !== "same-origin") return new Response(null, { status: 204 });
    const raw = await req.text(); if (raw.length > 2000) return new Response(null, { status: 204 }); const b = JSON.parse(raw) as { path?: string; source?: string; ref?: string }, path = String(b.path ?? "").split("?")[0]!.slice(0, 120); if (!/^\/[a-z0-9/-]*$/.test(path)) return new Response(null, { status: 204 });
    await rateLimit(`view:${(await clientInfo()).ip}`, 240, 3600); let ref = ""; try { const h = new URL(b.ref ?? "").hostname; ref = h === new URL(req.url).hostname || h === new URL(process.env.APP_URL ?? "http://localhost").hostname ? "" : h; } catch {}
    const source = (/^[a-z0-9_-]{1,40}$/i.test(b.source ?? "") ? b.source! : ref).slice(0, 80);
    await asService((q) => q("insert into page_views (day, path, source) values (current_date, $1, $2) on conflict (day, path, source) do update set views = page_views.views + 1", [path, source]));
  } catch {}
  return new Response(null, { status: 204 });
}
