import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { demoMode } from "./brand";
import { hashToken, newToken } from "./crypto";
import { asService, asUser, type Query } from "./db";
import type { OrgRole } from "./roles";

const secure = () => (process.env.APP_URL ?? "").startsWith("https://");
export const cookieName = () => (secure() ? "__Host-cv_session" : "cv_session");
const HOURS = 12, IDLE_MINUTES = 120;

export type Session = {
  id: string; userId: string; email: string; name: string; platformRole: "owner" | "admin" | "consultant" | null; mfaEnabled: boolean; mfaPassed: boolean;
  org: { id: string; name: string; slug: string; role: OrgRole; isDemo: boolean; plan: string; brandColour: string; requireMfa: boolean; aiEnabled: boolean; escalation: number; widgets: string[] } | null;
};
export async function clientInfo() {
  const h = await headers();
  return { ip: (h.get("x-forwarded-for") ?? "").split(",").at(-1)!.trim() || "local", agent: (h.get("user-agent") ?? "").slice(0, 250) };
}
export async function createSession(userId: string, mfaPassed: boolean, orgId?: string) {
  const token = newToken(), { ip, agent } = await clientInfo();
  await asService(async (q) => {
    const org = orgId ?? (await q("select org_id from memberships where user_id = $1 and active order by created_at limit 1", [userId]))[0]?.org_id ?? null;
    await q(`insert into sessions (token_hash, user_id, org_id, mfa_passed, ip, user_agent, expires_at) values ($1,$2,$3,$4,$5,$6, now() + make_interval(hours => ${HOURS}))`, [hashToken(token), userId, org, mfaPassed, ip, agent]);
  });
  (await cookies()).set(cookieName(), token, { httpOnly: true, secure: secure(), sameSite: "lax", path: "/", maxAge: HOURS * 3600 });
}
export const getSession = cache(async (): Promise<Session | null> => {
  const token = (await cookies()).get(cookieName())?.value;
  if (!token) return null;
  const [r] = await asService((q) => q(
    `update sessions s set last_seen_at = now() from users u where s.token_hash = $1 and u.id = s.user_id and s.revoked_at is null and s.expires_at > now()
       and s.last_seen_at > now() - make_interval(mins => ${IDLE_MINUTES}) and u.disabled_at is null
     returning s.id, s.user_id, s.org_id, s.mfa_passed, u.email, u.name, u.platform_role, u.mfa_enabled,
       (select jsonb_build_object('id', o.id, 'name', o.name, 'slug', o.slug, 'role', m.role, 'isDemo', o.is_demo, 'plan', o.plan, 'brandColour', o.brand_colour, 'requireMfa', o.require_mfa, 'aiEnabled', o.ai_enabled, 'escalation', o.risk_escalation_score, 'widgets', o.dashboard_widgets)
          from memberships m join organisations o on o.id = m.org_id where m.user_id = u.id and m.org_id = s.org_id and m.active) as org`, [hashToken(token)]));
  if (!r) return null;
  return { id: r.id, userId: r.user_id, email: r.email, name: r.name, platformRole: r.platform_role, mfaEnabled: r.mfa_enabled, mfaPassed: r.mfa_passed, org: r.org };
});
export async function endSession() {
  const jar = await cookies(), token = jar.get(cookieName())?.value;
  if (token) await asService((q) => q("update sessions set revoked_at = now() where token_hash = $1", [hashToken(token)]));
  jar.delete(cookieName());
}
/** Privileged people must use MFA. Shared demo logins are the only exception, and only in demo mode. */
export const needsMfaSetup = (s: Session) => !s.mfaEnabled && !(demoMode() && (s.org ? s.org.isDemo : s.email.endsWith(".example") && !!s.platformRole)) && (!!s.platformRole || s.org?.role === "org_admin" || !!s.org?.requireMfa);

export async function requireUser(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (s.mfaEnabled && !s.mfaPassed) redirect("/login/verify");
  return s;
}
export type OrgSession = Session & { org: NonNullable<Session["org"]> };
export async function requireOrg(roles?: OrgRole[]): Promise<OrgSession> {
  const s = await requireUser();
  if (needsMfaSetup(s)) redirect("/account/security?setup=required");
  if (!s.org) redirect(s.platformRole ? "/admin" : "/account/organisations");
  if (roles && !roles.includes(s.org.role)) redirect("/app?denied=1");
  return s as OrgSession;
}
export async function requirePlatform(adminOnly = false): Promise<Session> {
  const s = await requireUser();
  if (needsMfaSetup(s)) redirect("/account/security?setup=required");
  if (!s.platformRole || (adminOnly && s.platformRole === "consultant")) redirect(s.org ? "/app?denied=1" : "/login");
  return s;
}
export const dbFor = <T,>(s: Session, fn: (q: Query) => Promise<T>) => asUser({ userId: s.userId, orgId: s.org?.id ?? null }, fn);
export async function audit(q: Query, s: Session, action: string, entity?: string, entityId?: string | null, detail: object = {}, platform = false) {
  await q("insert into audit_log (org_id, user_id, actor, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5,$6,$7)", [platform ? null : s.org?.id ?? null, s.userId, s.name, action, entity, entityId, JSON.stringify(detail)]);
}
