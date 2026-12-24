import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { appUrl } from "./brand";
import { decrypt, encrypt, safeEqual } from "./crypto";

type Provider = { auth: string; token: string; id?: string; secret?: string; label: string };
export const providers = {
  microsoft: () => ({ label: "Microsoft", auth: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize", token: "https://login.microsoftonline.com/common/oauth2/v2.0/token", id: process.env.MICROSOFT_CLIENT_ID, secret: process.env.MICROSOFT_CLIENT_SECRET }),
  google: () => ({ label: "Google", auth: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token", id: process.env.GOOGLE_CLIENT_ID, secret: process.env.GOOGLE_CLIENT_SECRET }),
} satisfies Record<string, () => Provider>;
export type ProviderKey = keyof typeof providers;
export const isProvider = (p: string): p is ProviderKey => p === "microsoft" || p === "google";
export const configured = (p: ProviderKey) => { const c = providers[p](); return !!(c.id && c.secret); };
export type Purpose = "login" | "link" | "m365";
export const m365Scopes = ["SecurityEvents.Read.All", "AuditLog.Read.All", "DeviceManagementManagedDevices.Read.All"];
const redirectUri = (p: ProviderKey) => `${appUrl()}/api/auth/${p}/callback`;
const cookie = "cv_oauth";

export async function beginOAuth(p: ProviderKey, purpose: Purpose, userId: string | null, orgId: string | null) {
  const c = providers[p](), state = randomBytes(24).toString("base64url"), nonce = randomBytes(16).toString("base64url"), verifier = randomBytes(32).toString("base64url");
  (await cookies()).set(cookie, encrypt(JSON.stringify({ p, purpose, state, nonce, verifier, userId, orgId, at: Date.now() })), { httpOnly: true, sameSite: "lax", secure: appUrl().startsWith("https"), path: "/api/auth", maxAge: 600 });
  const scope = purpose === "m365" ? ["openid", "profile", "offline_access", ...m365Scopes.map((s) => `https://graph.microsoft.com/${s}`)].join(" ") : "openid email profile";
  return `${c.auth}?${new URLSearchParams({ client_id: c.id!, response_type: "code", redirect_uri: redirectUri(p), scope, state, nonce, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", ...(purpose === "m365" ? { prompt: "select_account" } : {}) })}`;
}
export async function finishOAuth(p: ProviderKey, params: URLSearchParams) {
  const jar = await cookies(), raw = jar.get(cookie)?.value; jar.delete({ name: cookie, path: "/api/auth" });
  if (!raw) throw new Error("Sign-in expired");
  const s = JSON.parse(decrypt(raw)) as { p: string; purpose: Purpose; state: string; nonce: string; verifier: string; userId: string | null; orgId: string | null; at: number };
  if (s.p !== p || Date.now() - s.at > 600_000 || !safeEqual(s.state, params.get("state") ?? "") || !params.get("code")) throw new Error("Sign-in could not be verified");
  const t = await exchange(p, { grant_type: "authorization_code", code: params.get("code")!, redirect_uri: redirectUri(p), code_verifier: s.verifier });
  // The ID token comes straight from the provider over TLS, so OIDC Core 3.1.3.7 lets us rely on that instead of the signature.
  const claims = JSON.parse(Buffer.from(String(t.id_token).split(".")[1] ?? "", "base64url").toString()) as Record<string, any>;
  if (claims.aud !== providers[p]().id || claims.nonce !== s.nonce || Number(claims.exp) * 1000 < Date.now()) throw new Error("Sign-in could not be verified");
  const subject = p === "microsoft" ? `${claims.tid}.${claims.oid}` : String(claims.sub);
  if (!subject || subject.includes("undefined")) throw new Error("Sign-in could not be verified");
  return { ...s, subject, name: String(claims.name ?? ""), email: p === "google" && claims.email_verified === true ? String(claims.email).toLowerCase() : null, tenant: claims.tid as string | undefined, refreshToken: t.refresh_token as string | undefined };
}
async function exchange(p: ProviderKey, body: Record<string, string>) {
  const c = providers[p](), r = await fetch(c.token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: c.id!, client_secret: c.secret!, ...body }), signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`The provider refused the request (${r.status})`);
  return (await r.json()) as Record<string, any>;
}
export const refresh = (p: ProviderKey, token: string) => exchange(p, { grant_type: "refresh_token", refresh_token: token });
