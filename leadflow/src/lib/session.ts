import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ROLES, type Role, type SessionUser } from "@/domain/types";
import { env } from "./env";

export const SESSION_COOKIE = "lf_session";
const key = () => new TextEncoder().encode(env.sessionSecret);
const secure = () => env.baseUrl.startsWith("https://");

/** What each role may do. Checked on the server for every page, action and API route. */
export const PERMISSIONS = {
  view: ["viewer", "reviewer", "admin"],
  review: ["reviewer", "admin"], // approve / reject / resolve, run reconciliation, import CSV
  admin: ["admin"], // sources, credentials, rules, settings, write enablement
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;
export const can = (u: SessionUser | null, p: Permission) => !!u && u.roles.some((r) => (PERMISSIONS[p] as readonly Role[]).includes(r));

/** Entra app role values -> application roles. Anything else is ignored. */
export const APP_ROLE_MAP: Record<string, Role> = { "LeadFlow.Admin": "admin", "LeadFlow.Reviewer": "reviewer", "LeadFlow.Viewer": "viewer" };

export async function createSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({ name: user.name, email: user.email, roles: user.roles }).setProtectedHeader({ alg: "HS256" }).setSubject(user.id)
    .setIssuer("leadflow").setAudience("leadflow").setIssuedAt().setExpirationTime("8h").sign(key());
}

export async function readSessionToken(token?: string): Promise<SessionUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { issuer: "leadflow", audience: "leadflow", algorithms: ["HS256"] });
    const roles = (Array.isArray(payload.roles) ? payload.roles : []).filter((r): r is Role => (ROLES as readonly string[]).includes(r as string));
    if (!payload.sub || !roles.length) return null;
    return { id: payload.sub, name: String(payload.name ?? ""), email: String(payload.email ?? ""), roles };
  } catch { return null; }
}

export async function setSession(user: SessionUser) {
  (await cookies()).set(SESSION_COOKIE, await createSessionToken(user), { httpOnly: true, secure: secure(), sameSite: "lax", path: "/", maxAge: 8 * 3600 });
}
export async function clearSession() { (await cookies()).delete(SESSION_COOKIE); }
export async function getUser(): Promise<SessionUser | null> { return readSessionToken((await cookies()).get(SESSION_COOKIE)?.value); }

export class ForbiddenError extends Error { constructor(p: Permission) { super(`You do not have permission to do this (requires ${p}).`); } }

/** Pages and actions: anonymous users go to sign-in; signed-in users without the permission go back to the overview with an explanation. Nothing after this call runs for them. */
export async function requireUser(p: Permission = "view"): Promise<SessionUser> {
  const u = await getUser();
  if (!u) redirect("/login");
  if (!can(u, "view")) throw new ForbiddenError("view");
  if (!can(u, p)) redirect(`/?notice=${encodeURIComponent("You do not have permission to do that. Ask a LeadFlow administrator if you need access.")}`);
  return u;
}
