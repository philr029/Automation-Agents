import { NextResponse, type NextRequest } from "next/server";
import { API, access, claims, clearSession, gotrue, refuse, safeNext, sameOrigin, setSession, throttled, type Factor, type Tokens } from "@/lib/server/session";

const ip = (r: NextRequest) => r.headers.get("x-real-ip") ?? r.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
const str = (v: unknown, max = 200) => (typeof v === "string" && v.length <= max ? v : "");
type User = { email?: string; factors?: Factor[] };

export async function GET(req: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  const { token, renewed } = await access();
  if (action === "continue") {
    const res = new NextResponse(null, { status: 303, headers: { location: token ? safeNext(req.nextUrl.searchParams.get("next")) : "/login", "cache-control": "no-store" } });
    if (renewed) setSession(res, renewed); else if (!token) clearSession(res);
    return res;
  }
  if (action !== "state") return refuse(404, "Not found");
  if (!token) return NextResponse.json({ stage: "password" }, { headers: { "cache-control": "no-store" } });
  const u = await gotrue<User>("GET", "/user", token);
  if (u.status !== 200) { const r = NextResponse.json({ stage: "password" }); clearSession(r); return r; }
  const verified = (u.data.factors ?? []).filter((f) => f.status === "verified");
  const res = NextResponse.json({ stage: claims(token)?.aal === "aal2" ? "done" : verified.length ? "code" : "enrol", email: u.data.email, factors: verified.map((f) => ({ id: f.id, name: f.friendly_name })) }, { headers: { "cache-control": "no-store" } });
  if (renewed) setSession(res, renewed);
  return res;
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  if (!sameOrigin(req)) return refuse(403, "This request did not come from BLACKFORGE");
  const { action } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  if (action === "login") {
    const email = str(body.email).trim().toLowerCase();
    if (throttled(`ip:${ip(req)}`, 30) || throttled(`em:${email}`)) return refuse(429, "Too many attempts. Wait five minutes and try again.");
    const r = await gotrue<Tokens>("POST", "/token?grant_type=password", undefined, { email, password: str(body.password) }, req.headers.get("user-agent"));
    if (r.status === 429) return refuse(429, "Too many attempts. Wait a few minutes and try again.");
    // One message for every failure, so this form does not reveal which addresses have accounts.
    if (r.status !== 200) return refuse(r.status >= 500 ? 503 : 401, r.status >= 500 ? "Sign-in is unavailable right now." : "That email and password don’t match.");
    const verified = (r.data.user?.factors ?? []).some((f) => f.status === "verified");
    const res = NextResponse.json({ stage: verified ? "code" : "enrol" }); setSession(res, r.data); return res;
  }
  if (action === "accept-invite") {
    if (throttled(`inv:${ip(req)}`)) return refuse(429, "Too many attempts. Wait five minutes and try again.");
    const r = await fetch(`${API()}/v1/public/invitations/accept`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: str(body.token), password: str(body.password), name: str(body.name) }), cache: "no-store" });
    return NextResponse.json(await r.json().catch(() => ({ detail: "The service is unavailable" })), { status: r.status });
  }

  const { token } = await access();
  if (action === "logout") { if (token) await gotrue("POST", "/logout?scope=local", token).catch(() => null); const res = NextResponse.json({ ok: true }); clearSession(res); return res; }
  if (!token) return refuse(401, "Your session has expired. Sign in again.");
  const aal = claims(token)?.aal;

  if (action === "enrol") {
    const u = await gotrue<User>("GET", "/user", token);
    const factors = u.data.factors ?? [];
    // Someone holding only a password must not be able to add their own second factor.
    if (factors.some((f) => f.status === "verified") && aal !== "aal2") return refuse(403, "Use your existing authenticator to sign in first");
    for (const f of factors) if (f.status === "unverified") await gotrue("DELETE", `/factors/${f.id}`, token);
    const r = await gotrue<{ id: string; totp: { secret: string; uri: string } }>("POST", "/factors", token, { factor_type: "totp", issuer: "BLACKFORGE", friendly_name: str(body.name, 60) || `Authenticator ${new Date().toISOString().slice(0, 16)}` });
    return r.status < 300 ? NextResponse.json({ factor_id: r.data.id, secret: r.data.totp.secret, uri: r.data.totp.uri }, { headers: { "cache-control": "no-store" } }) : refuse(502, "Could not start authenticator setup");
  }
  if (action === "verify") {
    const factor = str(body.factor_id, 60), code = str(body.code, 12).replace(/\s/g, "");
    if (!/^[0-9a-f-]{36}$/.test(factor) || !/^\d{6}$/.test(code)) return refuse(422, "Enter the six-digit code from your authenticator app");
    if (throttled(`mfa:${claims(token)?.sub}`)) return refuse(429, "Too many codes tried. Wait five minutes.");
    const ch = await gotrue<{ id: string }>("POST", `/factors/${factor}/challenge`, token);
    const r = await gotrue<Tokens>("POST", `/factors/${factor}/verify`, token, { challenge_id: ch.data.id, code });
    if (r.status !== 200) return refuse(401, "That code isn’t right. Codes change every 30 seconds, so try the current one.");
    const res = NextResponse.json({ stage: "done" }); setSession(res, r.data); return res;
  }
  if (aal !== "aal2") return refuse(403, "Multi-factor authentication is required");
  if (action === "factors") {
    const u = await gotrue<User>("GET", "/user", token);
    return NextResponse.json({ items: (u.data.factors ?? []).filter((f) => f.status === "verified").map((f) => ({ id: f.id, name: f.friendly_name })) });
  }
  if (action === "remove-factor") {
    const u = await gotrue<User>("GET", "/user", token);
    if ((u.data.factors ?? []).filter((f) => f.status === "verified").length < 2) return refuse(409, "Add another authenticator before removing this one");
    const r = await gotrue("DELETE", `/factors/${encodeURIComponent(str(body.factor_id, 60))}`, token); return r.status < 300 ? NextResponse.json({ ok: true }) : refuse(502, "Could not remove that authenticator");
  }
  if (action === "password") {
    const email = claims(token)?.email;
    if (throttled(`pw:${email}`, 5)) return refuse(429, "Too many attempts. Wait five minutes.");
    const check = await gotrue<Tokens>("POST", "/token?grant_type=password", undefined, { email, password: str(body.current) });
    if (check.status !== 200) return refuse(401, "Your current password isn’t right");
    await gotrue("POST", "/logout?scope=local", check.data.access_token);
    if (str(body.next).length < 12) return refuse(422, "Use at least 12 characters");
    const r = await gotrue("PUT", "/user", token, { password: str(body.next) });
    if (r.status !== 200) return refuse(422, r.data.error_code === "same_password" ? "Choose a password you haven’t used here" : "That password was refused. Try a longer one.");
    await gotrue("POST", "/logout?scope=others", token); return NextResponse.json({ ok: true });
  }
  return refuse(404, "Not found");
}
