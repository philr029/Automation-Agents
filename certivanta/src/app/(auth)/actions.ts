"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/components/client";
import { run, str } from "@/lib/action";
import { audit, clientInfo, createSession, endSession, getSession, requireUser } from "@/lib/auth";
import { appUrl, brand, demoMode } from "@/lib/brand";
import { decrypt, encrypt, hashPassword, hashToken, newToken, newTotpSecret, sign, safeEqual, verifyPassword, verifyTotp } from "@/lib/crypto";
import { asService } from "@/lib/db";
import { queueEmail } from "@/lib/email";
import { rateLimit } from "@/lib/ratelimit";
import { UserError } from "@/lib/records";
import { demoAccounts } from "@/lib/seed";
import { nextId } from "@/lib/ids";

const email = z.email().max(200);
const common = /^(password|qwerty|letmein|welcome|admin|12345|certivanta|football|iloveyou)/i;
function passwordProblem(p: string, e: string) { if (p.length < 12) return "Use at least 12 characters. Three random words work well"; if (p.length > 200) return "Keep it under 200 characters"; if (common.test(p) || new Set(p).size < 5) return "That password is too easy to guess"; if (p.toLowerCase().includes(e.split("@")[0]!.toLowerCase()) && e.split("@")[0]!.length > 3) return "Do not include your email address"; return null; }
const link = async (kind: "reset" | "verify" | "invite", to: string, userId: string | null, hours: number, org?: { id: string; role: string }) => { const t = newToken(); await asService((q) => q("insert into auth_tokens (kind, token_hash, email, user_id, org_id, role, expires_at) values ($1,$2,$3,$4,$5,$6, now() + make_interval(hours => $7))", [kind, hashToken(t), to, userId, org?.id ?? null, org?.role ?? null, hours])); return t; };
// Same work whether or not the account exists, so timing does not reveal it.
let dummy: Promise<string> | undefined;
const log = (userId: string | null, action: string, detail: object = {}) => asService((q) => q("insert into audit_log (org_id, user_id, actor, action, detail) values ((select org_id from memberships where user_id = $1 and active order by created_at limit 1), $1, (select name from users where id = $1), $2, $3)", [userId, action, JSON.stringify(detail)]));

export async function login(f: FormData): Promise<FormState> {
  return run(async () => {
    const e = str(f, "email").toLowerCase(), p = String(f.get("password") ?? "").slice(0, 200), { ip } = await clientInfo();
    if (!email.safeParse(e).success) return { errors: { email: "Enter your email address" } }; if (!p) return { errors: { password: "Enter your password" } };
    await rateLimit(`login-ip:${ip}`, 60, 900); await rateLimit(`login:${e}`, 12, 900);
    const [u] = await asService((q) => q("select id, password_hash, mfa_enabled, email_verified_at, disabled_at, locked_until > now() as locked from users where email = $1", [e]));
    const ok = await verifyPassword(p, u?.password_hash ?? (await (dummy ??= hashPassword("not-a-real-password"))));
    if (!u || !ok || u.locked || u.disabled_at) {
      if (u && !u.locked) { await asService((q) => q("update users set failed_logins = failed_logins + 1, locked_until = case when failed_logins + 1 >= 8 then now() + interval '15 minutes' else locked_until end where id = $1", [u.id])); await log(u.id, "auth.failed"); }
      return { error: "That email and password do not match. After several wrong tries an account pauses for 15 minutes." };
    }
    if (!u.email_verified_at) { const t = await link("verify", e, u.id, 24); await queueEmail(e, "Confirm your email address", `Confirm this address to finish setting up your account.\n\n${appUrl()}/verify-email?token=${t}\n\nThe link works for 24 hours.`); return { error: "Confirm your email address first. We have sent you a new link." }; }
    await asService((q) => q("update users set failed_logins = 0, locked_until = null where id = $1", [u.id]));
    await createSession(u.id, !u.mfa_enabled); await log(u.id, "auth.login");
    redirect(u.mfa_enabled ? "/login/verify" : "/app");
  });
}
export async function demoLogin(f: FormData): Promise<FormState> {
  return run(async () => {
    const e = str(f, "email"); if (!demoMode() || ![...demoAccounts.map((a) => a.email as string), "admin@brightwell.example"].includes(e)) throw new UserError("Demo sign-in is not available.");
    const [u] = await asService((q) => q("select id, platform_role, mfa_enabled from users where email = $1", [e])); if (!u) throw new UserError("Demo data has not been created. Run npm run db:seed.");
    await createSession(u.id, !u.mfa_enabled); redirect(u.mfa_enabled ? "/login/verify" : demoAccounts.find((a) => a.email === e)?.role === null ? "/admin" : "/app");
  });
}
export async function verifyMfa(f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await getSession(); if (!s) redirect("/login"); await rateLimit(`mfa:${s.userId}`, 8, 600);
    const code = str(f, "code").replace(/[\s-]/g, "").toUpperCase();
    const ok = await asService(async (q) => {
      const [u] = await q("select mfa_secret, mfa_last_step, recovery_codes from users where id = $1 for update", [s.userId]); if (!u?.mfa_secret) return false;
      const step = /^\d{6}$/.test(code) ? verifyTotp(decrypt(u.mfa_secret), code, Number(u.mfa_last_step ?? 0)) : null;
      if (step) { await q("update users set mfa_last_step = $2 where id = $1", [s.userId, step]); return true; }
      const h = hashToken(code); if (u.recovery_codes.includes(h)) { await q("update users set recovery_codes = array_remove(recovery_codes, $2) where id = $1", [s.userId, h]); return true; } return false;
    });
    if (!ok) return { errors: { code: "That code is not right, or has already been used. Wait for the next one and try again" } };
    // A new session token after the second factor, so an earlier one cannot be reused.
    const org = s.org?.id; await endSession(); await createSession(s.userId, true, org); redirect("/app");
  });
}
export async function logout() { await endSession(); redirect("/login?out=1"); }
export async function register(f: FormData): Promise<FormState> {
  return run(async () => {
    const v = { name: str(f, "name", 100), org: str(f, "organisation", 120), email: str(f, "email").toLowerCase(), size: Number(str(f, "employees")) || null }, p = String(f.get("password") ?? ""), errors: Record<string, string> = {}, { ip } = await clientInfo();
    if (v.name.length < 2) errors.name = "Enter your name"; if (v.org.length < 2) errors.organisation = "Enter your organisation's name"; if (!email.safeParse(v.email).success) errors.email = "Enter a work email like name@company.co.uk"; const pp = passwordProblem(p, v.email); if (pp) errors.password = pp; if (!f.get("terms")) errors.terms = "Agree to the terms to continue";
    if (Object.keys(errors).length) return { errors }; await rateLimit(`register:${ip}`, 10, 3600);
    const [had] = await asService((q) => q("select id, email_verified_at from users where email = $1", [v.email])), hash = await hashPassword(p);
    if (had) await queueEmail(v.email, "You already have an account", `Someone tried to create an account with this address. If it was you, sign in or reset your password.\n\n${appUrl()}/reset`);
    else {
      const id = await asService(async (q) => {
        const [u] = await q("insert into users (email, name, password_hash) values ($1,$2,$3) returning id", [v.email, v.name, hash]);
        const slug = `${v.org.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "org"}-${newToken().replace(/[^a-z0-9]/gi, "").slice(0, 6).toLowerCase()}`;
        const [o] = await q("insert into organisations (name, slug, employee_count) values ($1,$2,$3) returning id", [v.org, slug, v.size && v.size > 0 && v.size <= 100000 ? Math.round(v.size) : null]);
        await q("insert into memberships (user_id, org_id, role) values ($1,$2,'org_admin')", [u!.id, o!.id]);
        await q("insert into people (org_id, ref, name, email, user_id) values ($1,$2,$3,$4,$5)", [o!.id, await nextId(q, o!.id, "P"), v.name, v.email, u!.id]); return u!.id as string;
      });
      await queueEmail(v.email, "Confirm your email address", `Welcome to ${brand.name}. Confirm this address to finish setting up your account.\n\n${appUrl()}/verify-email?token=${await link("verify", v.email, id, 24)}\n\nThe link works for 24 hours.`);
    }
    return { ok: "Check your email. We have sent a link to finish setting up your account.", reset: true };
  });
}
export async function confirmEmail(token: string): Promise<FormState> {
  return run(async () => { const [t] = await asService((q) => q("update auth_tokens set used_at = now() where token_hash = $1 and kind = 'verify' and used_at is null and expires_at > now() returning user_id", [hashToken(token)])); if (!t) throw new UserError("This link has expired or was already used. Sign in to get a new one."); await asService((q) => q("update users set email_verified_at = now() where id = $1", [t.user_id])); redirect("/login?confirmed=1"); });
}
export async function requestReset(f: FormData): Promise<FormState> {
  return run(async () => {
    const e = str(f, "email").toLowerCase(), { ip } = await clientInfo(); if (!email.safeParse(e).success) return { errors: { email: "Enter your email address" } };
    await rateLimit(`reset-ip:${ip}`, 10, 3600); await rateLimit(`reset:${e}`, 4, 3600);
    const [u] = await asService((q) => q("select id from users where email = $1 and disabled_at is null", [e]));
    if (u) await queueEmail(e, "Reset your password", `Use this link to choose a new password.\n\n${appUrl()}/reset/confirm?token=${await link("reset", e, u.id, 1)}\n\nThe link works for one hour. If you did not ask for it, ignore this email.`);
    return { ok: "If that address has an account, a reset link is on its way.", reset: true };
  });
}
export async function confirmReset(token: string, f: FormData): Promise<FormState> {
  return run(async () => {
    const p = String(f.get("password") ?? ""), h = hashToken(token), { ip } = await clientInfo(); await rateLimit(`reset-use:${ip}`, 20, 3600);
    const [t] = await asService((q) => q("select user_id, email from auth_tokens where token_hash = $1 and kind = 'reset' and used_at is null and expires_at > now()", [h])); if (!t) throw new UserError("This link has expired or was already used. Ask for a new one.");
    const pp = passwordProblem(p, t.email); if (pp) return { errors: { password: pp } }; const hash = await hashPassword(p);
    await asService(async (q) => { if (!(await q("update auth_tokens set used_at = now() where token_hash = $1 and used_at is null returning id", [h])).length) throw new UserError("This link was already used."); await q("update auth_tokens set used_at = now() where user_id = $1 and kind = 'reset' and used_at is null", [t.user_id]); await q("update users set password_hash = $2, failed_logins = 0, locked_until = null, email_verified_at = coalesce(email_verified_at, now()) where id = $1", [t.user_id, hash]); await q("update sessions set revoked_at = now() where user_id = $1 and revoked_at is null", [t.user_id]); });
    await log(t.user_id, "auth.password_reset"); await queueEmail(t.email, "Your password was changed", `Your password was changed and every device was signed out. If this was not you, contact ${brand.supportEmail} straight away.`); redirect("/login?reset=1");
  });
}
export async function acceptInvite(token: string, f: FormData): Promise<FormState> {
  return run(async () => {
    const h = hashToken(token), s = await getSession(), { ip } = await clientInfo(); await rateLimit(`invite:${ip}`, 20, 3600);
    const [t] = await asService((q) => q("select t.*, u.id as existing from auth_tokens t left join users u on u.email = t.email where t.token_hash = $1 and t.kind = 'invite' and t.used_at is null and t.expires_at > now()", [h])); if (!t) throw new UserError("This invitation has expired or was already used. Ask for a new one.");
    let id = t.existing as string | null;
    if (id) { if (s?.userId !== id || (s.mfaEnabled && !s.mfaPassed)) throw new UserError("Sign in to the account this invitation was sent to, then open the link again."); }
    else { const name = str(f, "name", 100), p = String(f.get("password") ?? ""), errors: Record<string, string> = {}; if (name.length < 2) errors.name = "Enter your name"; const pp = passwordProblem(p, t.email); if (pp) errors.password = pp; if (Object.keys(errors).length) return { errors }; const hash = await hashPassword(p); id = (await asService((q) => q("insert into users (email, name, password_hash, email_verified_at) values ($1,$2,$3,now()) returning id", [t.email, name, hash])))[0]!.id; }
    await asService(async (q) => {
      if (!(await q("update auth_tokens set used_at = now() where id = $1 and used_at is null returning id", [t.id])).length) throw new UserError("This invitation was already used.");
      await q("insert into memberships (user_id, org_id, role) values ($1,$2,$3) on conflict (user_id, org_id) do update set role = excluded.role, active = true", [id, t.org_id, t.role]);
      if (!(await q("update people set user_id = $1 where org_id = $2 and email = $3 returning id", [id, t.org_id, t.email])).length) await q("insert into people (org_id, ref, name, email, user_id) select $1,$2,name,email,id from users where id = $3", [t.org_id, await nextId(q, t.org_id, "P"), id]);
    });
    if (s) await endSession(); const [u] = await asService((q) => q("select mfa_enabled from users where id = $1", [id])); await createSession(id!, !u!.mfa_enabled || !!s?.mfaPassed, t.org_id); redirect("/app");
  });
}
export async function switchOrg(f: FormData): Promise<FormState> {
  return run(async () => { const s = await requireUser(), id = str(f, "org"); const r = await asService((q) => q("update sessions set org_id = $2 where id = $1 and exists (select 1 from memberships where user_id = $3 and org_id = $2 and active) returning id", [s.id, id, s.userId])); if (!r.length) throw new UserError("You are not a member of that organisation."); redirect("/app"); });
}
export async function changePassword(f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireUser(), cur = String(f.get("current") ?? "").slice(0, 200), p = String(f.get("password") ?? ""); await rateLimit(`pw:${s.userId}`, 8, 900);
    const [u] = await asService((q) => q("select password_hash from users where id = $1", [s.userId])); if (u!.password_hash && !(await verifyPassword(cur, u!.password_hash))) return { errors: { current: "That is not your current password" } };
    const pp = passwordProblem(p, s.email); if (pp) return { errors: { password: pp } }; const hash = await hashPassword(p);
    await asService(async (q) => { await q("update users set password_hash = $2 where id = $1", [s.userId, hash]); await q("update sessions set revoked_at = now() where user_id = $1 and id <> $2 and revoked_at is null", [s.userId, s.id]); }); await log(s.userId, "auth.password_changed"); return { ok: "Password changed. Your other devices have been signed out.", reset: true };
  });
}
/** The secret travels in the form encrypted and tied to the account, so it is only saved once a code proves the app has it. */
export async function newMfa() { const s = await requireUser(), secret = newTotpSecret(), sealed = encrypt(`${s.userId}|${secret}`); return { secret, sealed: `${sealed}~${sign("mfa", sealed)}` }; }
export async function enableMfa(sealed: string, f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireUser(); if (s.mfaEnabled) throw new UserError("Two-step sign-in is already on."); await rateLimit(`mfa-set:${s.userId}`, 10, 600);
    const [box, sig] = sealed.split("~"); if (!box || !sig || !safeEqual(sig, sign("mfa", box))) throw new UserError("Start again: this setup has expired."); const [uid, secret] = decrypt(box).split("|"); if (uid !== s.userId) throw new UserError("Start again.");
    const step = verifyTotp(secret!, str(f, "code").replace(/\s/g, ""), 0); if (!step) return { errors: { code: "That code is not right. Check your phone's clock and try the next one" } };
    const codes = Array.from({ length: 8 }, () => newToken().replace(/[^a-z0-9]/gi, "").slice(0, 10).toUpperCase());
    await asService(async (q) => { await q("update users set mfa_secret = $2, mfa_enabled = true, mfa_last_step = $3, recovery_codes = $4 where id = $1", [s.userId, encrypt(secret!), step, codes.map(hashToken)]); await q("update sessions set mfa_passed = true where id = $1", [s.id]); await q("update sessions set revoked_at = now() where user_id = $1 and id <> $2 and revoked_at is null", [s.userId, s.id]); }); await log(s.userId, "auth.mfa_enabled");
    return { ok: "Two-step sign-in is on.", data: codes };
  });
}
export async function disableMfa(f: FormData): Promise<FormState> {
  return run(async () => { const s = await requireUser(); await rateLimit(`pw:${s.userId}`, 8, 900); const [u] = await asService((q) => q("select password_hash from users where id = $1", [s.userId])); if (!u!.password_hash || !(await verifyPassword(String(f.get("current") ?? "").slice(0, 200), u!.password_hash))) return { errors: { current: "That is not your current password" } }; await asService((q) => q("update users set mfa_enabled = false, mfa_secret = null, recovery_codes = '{}' where id = $1", [s.userId])); await log(s.userId, "auth.mfa_disabled"); return { ok: "Two-step sign-in is off." }; });
}
export async function revokeSessions(f: FormData): Promise<FormState> {
  return run(async () => { const s = await requireUser(), id = str(f, "id"); await asService((q) => id ? q("update sessions set revoked_at = now() where user_id = $1 and id = $2::uuid", [s.userId, id]) : q("update sessions set revoked_at = now() where user_id = $1 and id <> $2", [s.userId, s.id])); await log(s.userId, "auth.session_revoked"); void audit; return { ok: "Signed out." }; });
}
