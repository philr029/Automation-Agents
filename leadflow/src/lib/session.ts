import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, gt, isNull, lt } from "drizzle-orm";
import { getDb, schema, type Db } from "@/db/client";
import { ROLES, type Role, type SessionUser } from "@/domain/types";
import { env } from "./env";

export const SESSION_COOKIE = "lf_session";
const key = () => new TextEncoder().encode(env.sessionSecret);
const secure = () => env.baseUrl.startsWith("https://");

/** What each role may do. Checked on the server for every page, action and API route. */
export const PERMISSIONS = {
  view: ["viewer", "auditor", "reviewer", "manager", "automation_admin", "admin"],
  review: ["reviewer", "manager", "automation_admin", "admin"], // approve / reject / resolve, run reconciliation, import CSV, acknowledge alerts
  export: ["manager", "auditor", "admin"], // download customer data as CSV
  audit: ["auditor", "admin"], // read the audit log
  automation: ["automation_admin", "admin"], // rules, workflows, agents, test cases, SLA and allocation policy; engage the emergency stop
  admin: ["admin"], // sources, credentials, integrations, settings, Dynamics write enablement, releasing the emergency stop
} as const satisfies Record<string, readonly Role[]>;
export type Permission = keyof typeof PERMISSIONS;
export const can = (u: SessionUser | null, p: Permission) => !!u && u.roles.some((r) => (PERMISSIONS[p] as readonly Role[]).includes(r));

/** Entra app role values -> application roles. Anything else is ignored. */
export const APP_ROLE_MAP: Record<string, Role> = {
  "LeadFlow.Admin": "admin", "LeadFlow.AutomationAdmin": "automation_admin", "LeadFlow.Manager": "manager",
  "LeadFlow.Reviewer": "reviewer", "LeadFlow.Auditor": "auditor", "LeadFlow.Viewer": "viewer",
};

export async function createSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({ name: user.name, email: user.email, roles: user.roles, departments: user.departments ?? [], ...(user.sid ? { sid: user.sid } : {}) }).setProtectedHeader({ alg: "HS256" }).setSubject(user.id)
    .setIssuer("leadflow").setAudience("leadflow").setIssuedAt().setExpirationTime("8h").sign(key());
}

export async function readSessionToken(token?: string): Promise<SessionUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { issuer: "leadflow", audience: "leadflow", algorithms: ["HS256"] });
    const roles = (Array.isArray(payload.roles) ? payload.roles : []).filter((r): r is Role => (ROLES as readonly string[]).includes(r as string));
    if (!payload.sub || !roles.length) return null;
    const departments = (Array.isArray(payload.departments) ? payload.departments : []).filter((d): d is string => typeof d === "string").slice(0, 50);
    return { id: payload.sub, name: String(payload.name ?? ""), email: String(payload.email ?? ""), roles, departments, sid: typeof payload.sid === "string" ? payload.sid : undefined };
  } catch { return null; }
}

const SESSION_HOURS = 8;

/** Record the sign-in on the server and return the user carrying its session id. */
export async function openSession(db: Db, user: SessionUser, now = new Date()): Promise<SessionUser> {
  const [row] = await db.insert(schema.sessions).values({ userId: user.id, name: user.name, email: user.email, roles: user.roles, departments: user.departments ?? [], createdAt: now, expiresAt: new Date(now.getTime() + SESSION_HOURS * 3600_000) }).returning({ id: schema.sessions.id });
  await db.delete(schema.sessions).where(lt(schema.sessions.expiresAt, new Date(now.getTime() - 30 * 86400_000))); // housekeeping
  return { ...user, sid: row.id };
}
/** A signed cookie is not enough: its session row must exist, be unexpired and not have been revoked. */
export async function sessionIsLive(db: Db, user: SessionUser | null, now = new Date()): Promise<boolean> {
  if (!user?.sid || !/^[0-9a-f-]{36}$/.test(user.sid)) return false;
  const [row] = await db.select({ id: schema.sessions.id }).from(schema.sessions).where(and(eq(schema.sessions.id, user.sid), eq(schema.sessions.userId, user.id), isNull(schema.sessions.revokedAt), gt(schema.sessions.expiresAt, now)));
  return !!row;
}
export async function revokeSession(db: Db, sid: string, by: string, now = new Date()) {
  const [row] = await db.update(schema.sessions).set({ revokedAt: now, revokedBy: by }).where(and(eq(schema.sessions.id, sid), isNull(schema.sessions.revokedAt))).returning();
  return row ?? null;
}

export async function setSession(user: SessionUser) {
  const live = await openSession(await getDb(), user);
  (await cookies()).set(SESSION_COOKIE, await createSessionToken(live), { httpOnly: true, secure: secure(), sameSite: "lax", path: "/", maxAge: SESSION_HOURS * 3600 });
}
export async function clearSession() {
  const jar = await cookies(), u = await readSessionToken(jar.get(SESSION_COOKIE)?.value);
  if (u?.sid) await revokeSession(await getDb(), u.sid, u.email || u.id);
  jar.delete(SESSION_COOKIE);
}
export async function getUser(): Promise<SessionUser | null> {
  const u = await readSessionToken((await cookies()).get(SESSION_COOKIE)?.value);
  // Demo databases live in memory per server instance, so a session row written by one instance is unknown to the
  // next. The signed cookie alone is accepted there: demo holds only synthetic data and anyone may pick any role.
  return u && (env.isDemo || (await sessionIsLive(await getDb(), u))) ? u : null;
}

export class ForbiddenError extends Error { constructor(p: Permission) { super(`You do not have permission to do this (requires ${p}).`); } }

/** Pages and actions: anonymous users go to sign-in; signed-in users without the permission go back to the overview with an explanation. Nothing after this call runs for them. */
export async function requireUser(p: Permission = "view"): Promise<SessionUser> {
  const u = await getUser();
  if (!u) redirect("/login");
  if (!can(u, "view")) throw new ForbiddenError("view");
  if (!can(u, p)) redirect(`/?notice=${encodeURIComponent("You do not have permission to do that. Ask a LeadFlow administrator if you need access.")}`);
  return u;
}
