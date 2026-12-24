import "server-only";
import { createHash } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { appUrl } from "./env";
/** Microsoft Entra ID sign-in: OpenID Connect, authorisation code with PKCE. ENTRA_AUTHORITY only changes in tests or sovereign clouds. */
const authority = () => (process.env.ENTRA_AUTHORITY ?? "https://login.microsoftonline.com").replace(/\/$/, ""), tenant = () => process.env.ENTRA_TENANT ?? "organizations";
export const redirectUri = () => `${appUrl()}/api/auth/entra/callback`;
export const challenge = (v: string) => createHash("sha256").update(v).digest("base64url");
export const authoriseUrl = (state: string, nonce: string, verifier: string) => `${authority()}/${tenant()}/oauth2/v2.0/authorize?${new URLSearchParams({ client_id: process.env.ENTRA_CLIENT_ID!, response_type: "code", redirect_uri: redirectUri(), response_mode: "query", scope: "openid profile email", state, nonce, code_challenge: challenge(verifier), code_challenge_method: "S256", prompt: "select_account" })}`;
export type EntraUser = { tid: string; oid: string; email: string; name: string; mfa: boolean };
export async function redeem(code: string, verifier: string, nonce: string): Promise<EntraUser> {
  const r = await fetch(`${authority()}/${tenant()}/oauth2/v2.0/token`, { method: "POST", signal: AbortSignal.timeout(20_000), headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: process.env.ENTRA_CLIENT_ID!, client_secret: process.env.ENTRA_CLIENT_SECRET!, grant_type: "authorization_code", code, redirect_uri: redirectUri(), code_verifier: verifier }) });
  if (!r.ok) throw new Error("The sign-in code was not accepted");
  const { id_token } = await r.json(), jwks = createRemoteJWKSet(new URL(`${authority()}/${tenant()}/discovery/v2.0/keys`));
  const { payload: p } = await jwtVerify(id_token, jwks, { audience: process.env.ENTRA_CLIENT_ID!, algorithms: ["RS256"], clockTolerance: 60 });
  const guid = /^[0-9a-f-]{36}$/;
  // The issuer names the person's own tenant, so it is checked against the tenant claim in the same signed token.
  if (typeof p.tid !== "string" || !guid.test(p.tid) || p.iss !== `${authority()}/${p.tid}/v2.0` || p.nonce !== nonce || typeof p.oid !== "string" || !guid.test(p.oid)) throw new Error("The identity token is not valid");
  return { tid: p.tid, oid: p.oid, email: String(p.preferred_username ?? p.email ?? "").toLowerCase(), name: String(p.name ?? "").slice(0, 120), mfa: Array.isArray(p.amr) && (p.amr as string[]).includes("mfa") };
}
