import { NextResponse, type NextRequest } from "next/server";
import { API, access, clearSession, refuse, sameOrigin, setSession } from "@/lib/server/session";

const SAFE = /^[A-Za-z0-9._~%-]+$/;

async function handle(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  if (req.method !== "GET" && !sameOrigin(req)) return refuse(403, "This request did not come from BLACKFORGE");
  const parts = (await params).path.map(encodeURIComponent);
  if (parts.some((p) => p === "." || p === ".." || !SAFE.test(p)) || parts[0] === "public") return refuse(404, "Not found");
  const { token, renewed } = await access();
  if (!token) return refuse(401, "Your session has expired. Sign in again.");
  const body = req.method === "GET" || req.method === "DELETE" ? undefined : await req.text();
  let r: Response;
  try {
    r = await fetch(`${API()}/v1/${parts.join("/")}${req.nextUrl.search}`, { method: req.method, headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) }, body, cache: "no-store", redirect: "error", signal: req.signal });
  } catch { return refuse(503, "The BLACKFORGE API can’t be reached. Your changes were not saved."); }
  const headers = new Headers({ "cache-control": "no-store", "content-type": r.headers.get("content-type") ?? "application/json" });
  const res = new NextResponse(r.status === 204 ? null : r.body, { status: r.status, headers });
  if (r.status === 401) clearSession(res); else if (renewed) setSession(res, renewed);
  return res;
}
export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
export const maxDuration = 300;
