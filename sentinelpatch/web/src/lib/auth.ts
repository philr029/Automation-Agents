import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { hashToken, newToken } from "./crypto";
import { asService, asUser, type Query } from "./db";
import { demoMode } from "./env";
import { providerToOrg, type OrgRole, type ProviderRole } from "./roles";

const secure = () => (process.env.APP_URL ?? "").startsWith("https://");
export const cookieName = () => (secure() ? "__Host-sp_session" : "sp_session");
const HOURS = 12, IDLE_MINUTES = 60;
export type Org = { id: string; name: string; isDemo: boolean; aiEnabled: boolean; requireMfa: boolean; offlineHours: number; role: OrgRole };
export type Session = { id: string; userId: string; email: string; name: string; mfaEnabled: boolean; mfaPassed: boolean; provider: { id: string; name: string; role: ProviderRole } | null; org: Org | null };

export async function clientInfo() {
  const h = await headers();
  return { ip: (h.get("x-forwarded-for") ?? "").split(",").at(-1)!.trim() || "local", agent: (h.get("user-agent") ?? "").slice(0, 250) };
}
export async function createSession(userId: string, mfaPassed: boolean, orgId?: string) {
  const token = newToken(), { ip, agent } = await clientInfo();
  await asService(async (q) => {
    const [m] = orgId ? [{ org_id: orgId }] : await q("select org_id from memberships where user_id = $1 and active order by created_at limit 1", [userId]);
    await q(`insert into sessions (token_hash, user_id, org_id, mfa_passed, ip, user_agent, expires_at) values ($1,$2,$3,$4,$5,$6, now() + interval '${HOURS} hours')`, [hashToken(token), userId, m?.org_id ?? null, mfaPassed, ip, agent]);
  });
  (await cookies()).set(cookieName(), token, { httpOnly: true, secure: secure(), sameSite: "lax", path: "/", maxAge: HOURS * 3600 });
}
export const getSession = cache(async (): Promise<Session | null> => {
  const token = (await cookies()).get(cookieName())?.value;
  if (!token) return null;
  const [r] = await asService((q) => q(
    `update sessions s set last_seen_at = now() from users u where s.token_hash = $1 and u.id = s.user_id and s.revoked_at is null and s.expires_at > now() and s.last_seen_at > now() - interval '${IDLE_MINUTES} minutes' and u.disabled_at is null
     returning s.id, s.user_id, s.mfa_passed, u.email, u.name, u.mfa_enabled,
       (select jsonb_build_object('id', p.id, 'name', p.name, 'role', pm.role) from provider_members pm join providers p on p.id = pm.provider_id where pm.user_id = u.id limit 1) provider,
       (select jsonb_build_object('id', o.id, 'name', o.name, 'isDemo', o.is_demo, 'aiEnabled', o.ai_enabled, 'requireMfa', o.require_mfa, 'offlineHours', o.offline_hours, 'member', (select m.role from memberships m where m.user_id = u.id and m.org_id = o.id and m.active), 'viaProvider', (select pm.role from provider_members pm where pm.user_id = u.id and pm.provider_id = o.provider_id)) from organisations o where o.id = s.org_id) org`, [hashToken(token)]));
  if (!r) return null;
  const role: OrgRole | null = r.org ? r.org.member ?? (r.org.viaProvider ? providerToOrg(r.org.viaProvider) : null) : null;
  return { id: r.id, userId: r.user_id, email: r.email, name: r.name, mfaEnabled: r.mfa_enabled, mfaPassed: r.mfa_passed, provider: r.provider, org: role ? { ...r.org, role } : null };
});
export async function endSession() {
  const jar = await cookies(), token = jar.get(cookieName())?.value;
  if (token) await asService((q) => q("update sessions set revoked_at = now() where token_hash = $1", [hashToken(token)]));
  jar.delete(cookieName());
}
/** Shared demonstration logins are the only people who may skip MFA, and only in demo mode. Entra ID sign-ins arrive with MFA already proven. */
export const needsMfaSetup = (s: Session) => !s.mfaEnabled && !s.mfaPassed && !(demoMode() && s.email.endsWith(".example")) && (!!s.provider || s.org?.role === "org_admin" || !!s.org?.requireMfa);
export async function requireUser(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (s.mfaEnabled && !s.mfaPassed) redirect("/login/verify");
  return s;
}
export type OrgSession = Session & { org: Org };
export async function requireOrg(roles?: OrgRole[]): Promise<OrgSession> {
  const s = await requireUser();
  if (needsMfaSetup(s)) redirect("/account?setup=required");
  if (!s.org) redirect(s.provider ? "/provider" : "/account");
  if (roles && !roles.includes(s.org.role)) redirect("/app?denied=1");
  return s as OrgSession;
}
export async function requireProvider(roles?: ProviderRole[]) {
  const s = await requireUser();
  if (needsMfaSetup(s)) redirect("/account?setup=required");
  if (!s.provider || (roles && !roles.includes(s.provider.role))) redirect("/app?denied=1");
  return s as Session & { provider: NonNullable<Session["provider"]> };
}
export const dbFor = <T,>(s: Session, fn: (q: Query) => Promise<T>) => asUser({ userId: s.userId, orgId: s.org?.id ?? null }, fn);
export async function audit(q: Query, s: Session, action: string, entity?: string, entityId?: string | null, detail: object = {}) {
  await q("insert into audit_log (org_id, user_id, actor, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5,$6,$7)", [s.org?.id ?? null, s.userId, s.name, action, entity, entityId, JSON.stringify(detail)]);
}
