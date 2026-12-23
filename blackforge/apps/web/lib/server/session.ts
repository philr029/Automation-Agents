import "server-only";
import { cookies, headers } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Backend for the browser. Tokens live in httpOnly cookies, so page scripts never see them,
 * and the browser never talks to Supabase or the API's authenticated routes directly.
 */
const env = (k: string, d?: string) => {
  const v = process.env[k] ?? d;
  if (v === undefined) throw new Error(`${k} is not set`);
  return v;
};
export const API = () => env("BF_API_URL", "http://127.0.0.1:8000").replace(/\/$/, "");
const AUTH = () => env("BF_SUPABASE_URL", "http://127.0.0.1:54330").replace(/\/$/, "") + env("BF_AUTH_PATH", "/auth/v1");
const secure = process.env.BF_INSECURE_COOKIES !== "1" && process.env.NODE_ENV === "production";
export const AT = secure ? "__Host-bf_at" : "bf_at";
export const RT = secure ? "__Host-bf_rt" : "bf_rt";

export interface Tokens { access_token: string; refresh_token: string; expires_in: number; user?: { id: string; email?: string; factors?: Factor[] } }
export interface Factor { id: string; status: "verified" | "unverified"; factor_type: string; friendly_name?: string }

export async function gotrue<T>(method: string, path: string, token?: string, body?: unknown, ua?: string | null): Promise<{ status: number; data: T & { error_code?: string; msg?: string } }> {
  const headers: Record<string, string> = { "content-type": "application/json", apikey: process.env.BF_SUPABASE_PUBLISHABLE_KEY ?? "" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (ua) headers["user-agent"] = ua.slice(0, 300);
  const r = await fetch(AUTH() + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store", signal: AbortSignal.timeout(15_000) });
  return { status: r.status, data: await r.json().catch(() => ({})) };
}

export function setSession(res: NextResponse, t: Tokens) {
  const base = { httpOnly: true, secure, sameSite: "strict" as const, path: "/" };
  res.cookies.set(AT, t.access_token, { ...base, maxAge: t.expires_in });
  res.cookies.set(RT, t.refresh_token, { ...base, maxAge: 60 * 60 * 24 * 14 });
}
export function clearSession(res: NextResponse) {
  for (const n of [AT, RT]) res.cookies.set(n, "", { httpOnly: true, secure, sameSite: "strict", path: "/", maxAge: 0 });
}

/** Expiry is read without verifying: the API verifies every token, this only decides whether to refresh first. */
export function claims(token: string): { exp: number; aal?: string; email?: string; sub?: string; session_id?: string } | null {
  try { return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString()); } catch { return null; }
}

// Refresh tokens rotate, so parallel requests must share one refresh.
const inflight = new Map<string, Promise<Tokens | null>>();
export function refresh(rt: string, ua?: string | null): Promise<Tokens | null> {
  let p = inflight.get(rt);
  if (!p) {
    p = gotrue<Tokens>("POST", "/token?grant_type=refresh_token", undefined, { refresh_token: rt }, ua).then((r) => (r.status === 200 ? r.data : null));
    inflight.set(rt, p);
    void p.finally(() => setTimeout(() => inflight.delete(rt), 10_000)).catch(() => {});
  }
  return p;
}

/** The stored access token if it is still valid. Never refreshes, so it is safe in server components. */
export async function currentToken(): Promise<string | null> {
  const at = (await cookies()).get(AT)?.value, c = at ? claims(at) : null;
  return at && c && c.exp * 1000 > Date.now() + 5_000 ? at : null;
}
/** Only paths on this site. "//host" and "/\\host" are treated as other sites by browsers. */
export const safeNext = (v: string | null) => (v && /^\/(?![/\\])[^\s\\]*$/.test(v) && !v.startsWith("/api/") ? v : "/");

/** The current access token, refreshed if it is about to expire. `renewed` must be written to the response. */
export async function access(): Promise<{ token: string | null; renewed: Tokens | null }> {
  const jar = await cookies();
  const at = jar.get(AT)?.value, rt = jar.get(RT)?.value;
  const c = at ? claims(at) : null;
  if (at && c && c.exp * 1000 > Date.now() + 20_000) return { token: at, renewed: null };
  const t = rt ? await refresh(rt, (await headers()).get("user-agent")) : null;
  return { token: t?.access_token ?? null, renewed: t };
}

/** SameSite=Strict cookies plus an Origin check on anything that changes state. */
export function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") === "same-origin";
  try { return new URL(origin).host === (process.env.BF_WEB_ORIGIN ? new URL(process.env.BF_WEB_ORIGIN).host : req.headers.get("host")); } catch { return false; }
}
export const refuse = (status: number, detail: string, extra: object = {}) => NextResponse.json({ detail, ...extra }, { status, headers: { "cache-control": "no-store" } });

/** Per-address limit on sign-in attempts. Supabase Auth applies its own limits as well. */
const tries = new Map<string, number[]>();
export function throttled(key: string, limit = 10, windowMs = 5 * 60_000): boolean {
  const now = Date.now(), list = (tries.get(key) ?? []).filter((t) => t > now - windowMs);
  list.push(now); tries.set(key, list);
  if (tries.size > 5000) tries.delete(tries.keys().next().value!);
  return list.length > limit;
}
