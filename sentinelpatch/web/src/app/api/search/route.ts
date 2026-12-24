import { dbFor, getSession, needsMfaSetup } from "@/lib/auth";
import { rateLimit, RateLimited } from "@/lib/ratelimit";
export async function GET(req: Request) {
  const s = await getSession(), t = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 80); if (!s?.org || (s.mfaEnabled && !s.mfaPassed) || needsMfaSetup(s)) return Response.json([], { status: 401 }); if (t.length < 2) return Response.json([]);
  try { await rateLimit(`search:${s.userId}`, 240, 60); } catch (e) { if (e instanceof RateLimited) return Response.json([], { status: 429 }); throw e; }
  const like = `%${t.replace(/[\\%_]/g, "\\$&")}%`, o = s.org.id;
  return Response.json(await dbFor(s, async (q) => [
    ...(await q("select 'Device' kind, hostname title, coalesce(os_name,'') || coalesce(', ' || owner_name,'') note, '/app/devices/' || id href from devices where org_id = $1 and status = 'active' and (hostname ilike $2 or owner_name ilike $2) order by hostname limit 6", [o, like])),
    ...(await q("select 'CVE' kind, a.cve_id title, coalesce(a.title, left(a.description,90)) note, '/app/findings/' || a.cve_id href from advisories a where a.cve_id in (select cve_id from findings where org_id = $1) and (a.cve_id ilike $2 or a.title ilike $2) order by a.kev desc, a.cve_id desc limit 6", [o, like])),
    ...(await q("select 'Software' kind, name title, count(distinct device_id) || ' device(s)' note, '/app/devices?software=' || replace(replace(replace(replace(name,'%','%25'),'&','%26'),'+','%2B'),'#','%23') href from software where org_id = $1 and removed_at is null and name ilike $2 group by name order by count(*) desc limit 6", [o, like])),
  ]));
}
