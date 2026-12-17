import { CryptoProvider } from "@azure/msal-node";
import type { Role, SessionUser } from "@/domain/types";
import type { Settings } from "@/domain/settings";
import { env } from "./env";
import { departmentsFromClaims } from "./scope";
import { APP_ROLE_MAP } from "./session";
import { msalApp } from "./tokens";

const SCOPES = ["openid", "profile", "email"];
const redirectUri = () => `${env.baseUrl}/api/auth/callback`;

export async function beginLogin() {
  const cp = new CryptoProvider();
  const { verifier, challenge } = await cp.generatePkceCodes();
  const state = cp.createNewGuid();
  const url = await msalApp().getAuthCodeUrl({ scopes: SCOPES, redirectUri: redirectUri(), state, codeChallenge: challenge, codeChallengeMethod: "S256", prompt: "select_account" });
  return { url, state, verifier };
}

/** Exchange the code, then enforce single-tenant sign-in and map Entra app roles to application roles. */
export async function completeLogin(code: string, verifier: string, access: Pick<Settings, "access"> = { access: { departmentRoles: {}, requireDepartment: false } }): Promise<{ user?: SessionUser; error?: string }> {
  const r = await msalApp().acquireTokenByCode({ code, scopes: SCOPES, redirectUri: redirectUri(), codeVerifier: verifier });
  const c = (r.idTokenClaims ?? {}) as { tid?: string; oid?: string; name?: string; preferred_username?: string; email?: string; roles?: string[] };
  if (!c.tid || c.tid !== env.tenantId) return { error: "wrong_tenant" };
  const roles = [...new Set((c.roles ?? []).map((x) => APP_ROLE_MAP[x]).filter((x): x is Role => !!x))];
  if (!c.oid || !roles.length) return { error: "no_role" };
  return { user: { id: c.oid, name: c.name ?? c.preferred_username ?? "", email: c.email ?? c.preferred_username ?? "", roles, departments: departmentsFromClaims(c.roles, access) } };
}
