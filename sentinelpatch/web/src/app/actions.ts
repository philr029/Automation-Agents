"use server";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { run, str, UserError, type FormState } from "@/lib/action";
import { assessCompliance } from "@/lib/assess";
import { answer, jobs, needsCve, type Job } from "@/lib/assistant";
import { audit, clientInfo, createSession, dbFor, endSession, getSession, requireOrg, requireProvider, requireUser } from "@/lib/auth";
import { ceStatus, controlById } from "@/lib/ce";
import { decrypt, encrypt, encryptBytes, hashPassword, hashToken, newToken, newTotpSecret, sha256, sign, safeEqual, verifyPassword, verifyTotp } from "@/lib/crypto";
import { asService } from "@/lib/db";
import { demoPeople } from "@/lib/demo";
import { appUrl, demoMode } from "@/lib/env";
import { uuid } from "@/lib/format";
import { rateLimit } from "@/lib/ratelimit";
import { roleLabel } from "@/lib/roles";
const STAFF = ["org_admin", "technician"] as const, email = (f: FormData) => { const e = str(f, "email", 200).toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new UserError("Enter a full email address."); return e; };
const id = (f: FormData, k: string) => { const v = str(f, k); if (!uuid(v)) throw new UserError("Choose an item from the list."); return v; }, optId = (f: FormData, k: string) => (str(f, k) ? id(f, k) : null);
const need = (f: FormData, k: string, what: string, max = 300) => { const v = str(f, k, max); if (!v) throw new UserError(`Enter ${what}.`); return v; };
const date = (f: FormData, k: string, what: string, future = false) => { const v = need(f, k, what); if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(+new Date(v))) throw new UserError(`Enter ${what} as a date.`); if (future && v <= new Date().toISOString().slice(0, 10)) throw new UserError(`Choose ${what} in the future.`); return v; };
const strong = (p: string) => { if (p.length < 12) throw new UserError("Use a password of at least 12 characters."); if (p.length > 200) throw new UserError("That password is too long."); if (/^(.)\1+$/.test(p) || /password|sentinelpatch|qwerty|123456789/i.test(p)) throw new UserError("That password is too easy to guess."); return p; };
const pw = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" ? v.slice(0, 400) : ""; };

// Sign-in
export async function signIn(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => {
    const mail = email(f), { ip } = await clientInfo(); await rateLimit(`login:${ip}`, 30, 900); await rateLimit(`login:${mail}`, 10, 900);
    const [u] = await asService((q) => q("select id, password_hash, mfa_enabled, disabled_at from users where email = $1", [mail]));
    if (!(await verifyPassword(pw(f, "password"), u?.password_hash)) || u!.disabled_at) throw new UserError("That email and password do not match an account.");
    await createSession(u!.id, false); redirect(u!.mfa_enabled ? "/login/verify" : "/app");
  });
}
export async function verifyMfa(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await getSession(); if (!s) redirect("/login"); await rateLimit(`mfa:${s.userId}`, 8, 600);
    await asService(async (q) => { const [u] = await q("select mfa_secret, mfa_last_step from users where id = $1 for update", [s.userId]), step = u?.mfa_secret ? verifyTotp(decrypt(u.mfa_secret), str(f, "code").replace(/\s/g, ""), u.mfa_last_step ? Number(u.mfa_last_step) : null) : null;
      if (!step) throw new UserError("That code is not right, or has been used. Wait for the next one and try again."); await q("update users set mfa_last_step = $2 where id = $1", [s.userId, step]); await q("update sessions set mfa_passed = true where id = $1", [s.id]); });
    redirect("/app");
  });
}
export async function demoSignIn(f: FormData) {
  if (!demoMode()) redirect("/login"); const p = demoPeople.find((x) => x.email === str(f, "email")); if (!p) redirect("/login");
  await rateLimit(`demo:${(await clientInfo()).ip}`, 120, 900);
  const [u] = await asService((q) => q("select id from users where email = $1", [p.email])); if (!u) redirect("/login?error=demo"); await createSession(u.id, false); redirect("provider" in p ? "/provider" : "/app");
}
export async function signOut() { await endSession(); redirect("/login"); }
export async function switchOrg(f: FormData) {
  const s = await requireUser(), org = str(f, "org"); if (!uuid(org)) redirect("/app");
  const [ok] = await dbFor(s, (q) => q("select id from organisations where id = $1", [org])); if (ok) await asService((q) => q("update sessions set org_id = $2 where id = $1", [s.id, org])); redirect("/app");
}
export async function startMfa(): Promise<{ secret: string; qr: string; proof: string } | { error: string }> {
  const s = await requireUser(); if (s.mfaEnabled) return { error: "Two-step sign-in is already on." }; if (demoMode() && s.email.endsWith(".example")) return { error: "Shared demonstration accounts cannot turn this on." };
  const secret = newTotpSecret(), uri = `otpauth://totp/SentinelPatch:${encodeURIComponent(s.email)}?secret=${secret}&issuer=SentinelPatch`;
  return { secret, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }), proof: sign("mfa-setup", `${s.userId}:${secret}`) };
}
export async function confirmMfa(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireUser(), secret = str(f, "secret"); await rateLimit(`mfa:${s.userId}`, 8, 600); if (s.mfaEnabled || !safeEqual(sign("mfa-setup", `${s.userId}:${secret}`), str(f, "proof"))) throw new UserError("Start the set-up again."); const step = verifyTotp(secret, str(f, "code").replace(/\s/g, ""), null); if (!step) throw new UserError("That code is not right. Check the time on your phone and try the next one.");
    await asService(async (q) => { await q("update users set mfa_enabled = true, mfa_secret = $2, mfa_last_step = $3 where id = $1", [s.userId, encrypt(secret), step]); await q("update sessions set mfa_passed = true where id = $1", [s.id]); await q("update sessions set revoked_at = now() where user_id = $1 and id <> $2 and revoked_at is null", [s.userId, s.id]); });
    revalidatePath("/account"); return { ok: "Two-step sign-in is on. Other sessions have been signed out." };
  });
}
export async function changePassword(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireUser(); if (demoMode() && s.email.endsWith(".example")) throw new UserError("Shared demonstration accounts have no password."); await rateLimit(`pw:${s.userId}`, 8, 900);
    const [u] = await asService((q) => q("select password_hash from users where id = $1", [s.userId])); if (u?.password_hash && !(await verifyPassword(pw(f, "current"), u.password_hash))) throw new UserError("Your current password is not right."); const next = await hashPassword(strong(pw(f, "next")));
    await asService(async (q) => { await q("update users set password_hash = $2 where id = $1", [s.userId, next]); await q("update sessions set revoked_at = now() where user_id = $1 and id <> $2 and revoked_at is null", [s.userId, s.id]); }); return { ok: "Password changed. Other sessions have been signed out." };
  });
}
export async function signOutOthers(): Promise<FormState> { return run(async () => { const s = await requireUser(); await asService((q) => q("update sessions set revoked_at = now() where user_id = $1 and id <> $2 and revoked_at is null", [s.userId, s.id])); revalidatePath("/account"); return { ok: "Other sessions have been signed out." }; }); }
export async function acceptInvite(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => {
    await rateLimit(`invite:${(await clientInfo()).ip}`, 20, 900); const s = await getSession(), hash = hashToken(str(f, "token"));
    const user = await asService(async (q) => {
      const [i] = await q("select * from invitations where token_hash = $1 and accepted_at is null and expires_at > now() for update", [hash]); if (!i) throw new UserError("This invitation has expired or has been used. Ask for a new one.");
      let [u] = await q("select id, email from users where email = $1", [i.email]);
      if (u) { if (s?.userId !== u.id || (s!.mfaEnabled && !s!.mfaPassed)) throw new UserError("You already have an account. Sign in with it first, then open this link again."); }
      else [u] = await q("insert into users (email, name, password_hash) values ($1,$2,$3) returning id, email", [i.email, need(f, "name", "your name", 120), await hashPassword(strong(pw(f, "password")))]);
      await q("insert into memberships (org_id, user_id, role) values ($1,$2,$3) on conflict (org_id, user_id) do update set role = excluded.role, active = true", [i.org_id, u!.id, i.role]); await q("update invitations set accepted_at = now() where id = $1", [i.id]);
      await q("insert into audit_log (org_id, user_id, actor, action, entity) values ($1,$2,$3,'member.joined','member')", [i.org_id, u!.id, u!.email]); return { id: u!.id, org: i.org_id };
    });
    if (s) await asService((q) => q("update sessions set org_id = $2 where id = $1", [s.id, user.org])); else await createSession(user.id, false, user.org); redirect("/app");
  });
}

// Managed service providers
export async function createCustomer(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireProvider(["msp_admin"]), name = need(f, "name", "the customer's name", 120), slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50)}-${randomBytes(3).toString("hex")}`;
    await asService(async (q) => { const [o] = await q("insert into organisations (provider_id, name, slug, is_demo) values ($1,$2,$3,$4) returning id", [s.provider.id, name, slug, demoMode() && s.email.endsWith(".example")]); await q("insert into audit_log (org_id, user_id, actor, action, entity) values ($1,$2,$3,'organisation.created','organisation')", [o!.id, s.userId, s.name]); }); revalidatePath("/provider"); return { ok: `${name} has been added.` };
  });
}

// Devices
export async function createCode(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireOrg([...STAFF]), label = need(f, "label", "a label", 80), uses = Number(str(f, "uses") || 1), days = Number(str(f, "days") || 7), token = `spe_${newToken()}`; if (!Number.isInteger(uses) || uses < 1 || uses > 5000 || ![1, 7, 30].includes(days)) throw new UserError("Check the number of devices and the expiry.");
    await dbFor(s, async (q) => { await q("insert into enrolment_tokens (org_id, label, token_hash, group_id, max_uses, expires_at, created_by) values ($1,$2,$3,$4,$5, now() + make_interval(days => $6), $7)", [s.org.id, label, hashToken(token), optId(f, "group"), uses, days, s.userId]); await audit(q, s, "enrolment_code.created", "enrolment_code", label, { uses, days }); });
    revalidatePath("/app/enrol"); return { ok: "Your code is ready. It is shown only once.", data: { token, server: appUrl() } };
  });
}
export async function revokeCode(_: FormState, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg([...STAFF]); await dbFor(s, async (q) => { await q("update enrolment_tokens set revoked_at = now() where id = $1", [id(f, "id")]); await audit(q, s, "enrolment_code.revoked", "enrolment_code", str(f, "id")); }); revalidatePath("/app/enrol"); return { ok: "The code no longer works." }; }); }
export async function updateDevice(_: FormState, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg([...STAFF]), d = id(f, "id"); await dbFor(s, async (q) => { const r = await q("update devices set owner_name = $2, owner_email = $3, group_id = $4 where id = $1 returning id", [d, str(f, "owner", 120) || null, str(f, "email") ? email(f) : null, optId(f, "group")]); if (!r.length) throw new UserError("That device was not found."); await audit(q, s, "device.updated", "device", d); }); revalidatePath(`/app/devices/${d}`); return { ok: "Saved." }; }); }
export async function retireDevice(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => { const s = await requireOrg([...STAFF]), d = id(f, "id"), lost = str(f, "how") === "revoked";
    await dbFor(s, async (q) => { const r = await q("update devices set status = $2 where id = $1 and status = 'active' returning hostname", [d, lost ? "revoked" : "retired"]); if (!r.length) throw new UserError("That device is not active."); await q("update device_certs set revoked_at = now(), revoked_reason = $2 where device_id = $1 and revoked_at is null", [d, lost ? "Lost or stolen" : "Retired"]); await audit(q, s, lost ? "device.revoked" : "device.retired", "device", d, { hostname: r[0]!.hostname }); });
    revalidatePath("/app", "layout"); return { ok: lost ? "The device's identity has been revoked. It can no longer report." : "The device has been retired." }; });
}
export async function addGroup(_: FormState, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg([...STAFF]), n = need(f, "name", "a group name", 60); await dbFor(s, async (q) => { await q("insert into device_groups (org_id, name) values ($1,$2)", [s.org.id, n]); await audit(q, s, "group.created", "group", n); }); revalidatePath("/app/settings"); return { ok: `${n} has been added.` }; }); }
export async function deleteGroup(_: FormState, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg([...STAFF]); await dbFor(s, async (q) => { await q("delete from device_groups where id = $1", [id(f, "id")]); await audit(q, s, "group.deleted", "group", str(f, "id")); }); revalidatePath("/app/settings"); return { ok: "The group has been removed. Its devices are still enrolled." }; }); }

// Findings and tasks
export async function updateFinding(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireOrg([...STAFF]), fid = id(f, "id"), status = str(f, "status"), note = str(f, "note", 1000); if (!["open", "in_progress", "accepted", "false_positive"].includes(status)) throw new UserError("Choose a status. A finding closes by itself when a device check shows the fixed version.");
    if (status === "accepted" && s.org.role !== "org_admin") throw new UserError("Only an organisation administrator can accept a risk."); if ((status === "accepted" || status === "false_positive") && note.length < 10) throw new UserError("Explain the reason in a sentence, so that others can check it later."); const until = status === "accepted" ? date(f, "until", "an end date", true) : null;
    const dev = await dbFor(s, async (q) => { const [r] = await q("update findings set status = $2, note = coalesce(nullif($3,''), note), exception_until = $4 where id = $1 and status <> 'resolved' returning device_id, cve_id", [fid, status, note, until]); if (!r) throw new UserError("That finding is already closed."); await q("insert into finding_events (org_id, finding_id, device_id, actor, kind, note) values ($1,$2,$3,$4,$5,$6)", [s.org.id, fid, r.device_id, s.name, status, note || null]); await audit(q, s, "finding.updated", "finding", fid, { cve: r.cve_id, status }); return r.device_id; });
    await asService((q) => assessCompliance(q, dev)); revalidatePath("/app", "layout"); return { ok: "Saved." };
  });
}
export async function createTask(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireOrg([...STAFF]), title = need(f, "title", "a title", 160), due = date(f, "due", "a due date"), who = optId(f, "assignee"), cve = str(f, "cve"), sw = str(f, "software", 200);
    const n = await dbFor(s, async (q) => {
      await q("select pg_advisory_xact_lock(hashtext($1))", [`task:${s.org.id}`]); if (who && !(await q("select 1 from memberships where org_id = $1 and user_id = $2 and active", [s.org.id, who])).length) throw new UserError("Choose someone in this organisation.");
      const [t] = await q("insert into tasks (org_id, number, title, detail, assignee_id, due_on, created_by) values ($1, (select coalesce(max(number),0) + 1 from tasks where org_id = $1), $2,$3,$4,$5,$6) returning id, number", [s.org.id, title, str(f, "detail", 4000), who, due, s.userId]);
      const linked = cve || sw ? await q("update findings set task_id = $1, status = case when status = 'open' then 'in_progress' else status end where org_id = $2 and status in ('open','in_progress') and ($3 = '' or cve_id = $3) and ($4 = '' or software_name = $4) and device_id in (select id from devices where status = 'active') returning id, device_id", [t!.id, s.org.id, cve, sw]) : [];
      for (const x of linked) await q("insert into finding_events (org_id, finding_id, device_id, actor, kind, note) values ($1,$2,$3,$4,'task',$5)", [s.org.id, x.id, x.device_id, s.name, `Added to task ${t!.number}: ${title}`]); await audit(q, s, "task.created", "task", t!.id, { findings: linked.length }); return { number: t!.number, linked: linked.length };
    });
    revalidatePath("/app", "layout"); return { ok: `Task ${n.number} created${n.linked ? ` with ${n.linked} finding${n.linked === 1 ? "" : "s"}` : ""}.` };
  });
}
export async function updateTask(_: FormState, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg([...STAFF]), t = id(f, "id"), st = str(f, "status"), who = optId(f, "assignee"); if (!["open", "in_progress", "done"].includes(st)) throw new UserError("Choose a status."); await dbFor(s, async (q) => { if (who && !(await q("select 1 from memberships where org_id = $1 and user_id = $2 and active", [s.org.id, who])).length) throw new UserError("Choose someone in this organisation."); const r = await q("update tasks set status = $2, assignee_id = $3, due_on = $4, completed_at = case when $2 = 'done' then coalesce(completed_at, now()) end where id = $1 returning id", [t, st, who, date(f, "due", "a due date")]); if (!r.length) throw new UserError("That task was not found."); await audit(q, s, "task.updated", "task", t, { status: st }); }); revalidatePath("/app/tasks"); return { ok: "Saved." }; }); }

// Cyber Essentials readiness
export async function saveControl(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireOrg([...STAFF]), c = controlById(str(f, "control")), st = str(f, "status"), verified = f.get("verified") === "on", reason = str(f, "exception", 1000); if (!c || !(st in ceStatus)) throw new UserError("Choose a result."); if (st === "not_applicable" && str(f, "notes", 4000).length < 10) throw new UserError("Explain in the notes why this does not apply."); const until = reason ? date(f, "exceptionUntil", "an end date for the exception", true) : null;
    await dbFor(s, async (q) => { await q(`insert into ce_answers (org_id, control_id, status, notes, verified_by, verified_at, review_on, exception_reason, exception_until, updated_at) values ($1,$2,$3,$4,$5, case when $5::text is null then null else now() end, $6,$7,$8, now()) on conflict (org_id, control_id) do update set status = excluded.status, notes = excluded.notes, verified_by = excluded.verified_by, verified_at = excluded.verified_at, review_on = excluded.review_on, exception_reason = excluded.exception_reason, exception_until = excluded.exception_until, updated_at = now()`, [s.org.id, c.id, st, str(f, "notes", 4000), verified ? s.name : null, str(f, "review") ? date(f, "review", "a review date") : null, reason || null, until]); await audit(q, s, "readiness.updated", "control", c.id, { status: st, verified }); });
    revalidatePath("/app/readiness", "layout"); return { ok: "Saved." };
  });
}
const magic: [string, (b: Uint8Array) => boolean][] = [["application/pdf", (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46], ["image/png", (b) => b[0] === 0x89 && b[1] === 0x50], ["image/jpeg", (b) => b[0] === 0xff && b[1] === 0xd8], ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", (b) => b[0] === 0x50 && b[1] === 0x4b], ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", (b) => b[0] === 0x50 && b[1] === 0x4b], ["text/plain", (b) => !b.includes(0)], ["text/csv", (b) => !b.includes(0)]];
export async function uploadEvidence(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireOrg([...STAFF]), c = controlById(str(f, "control")), file = f.get("file"); if (!c || !(file instanceof File) || !file.size) throw new UserError("Choose a file."); if (file.size > 3 * 1024 * 1024) throw new UserError("Files can be up to 3 MB."); await rateLimit(`upload:${s.userId}`, 60, 3600);
    const b = new Uint8Array(await file.arrayBuffer()), ok = magic.find(([m, t]) => m === file.type && t(b)); if (!ok) throw new UserError("Use a PDF, PNG, JPEG, Word, Excel, text or CSV file.");
    await dbFor(s, async (q) => { const [n] = await q("select count(*)::int n from ce_evidence where org_id = $1", [s.org.id]); if (n!.n >= 500) throw new UserError("This organisation has reached 500 evidence files. Remove some first."); await q("insert into ce_evidence (org_id, control_id, name, mime, size, sha256, bytes, uploaded_by) values ($1,$2,$3,$4,$5,$6,$7,$8)", [s.org.id, c.id, file.name.replace(/[\r\n"\\/]/g, " ").slice(0, 160), ok[0], file.size, sha256(b), encryptBytes(b), s.name]); await audit(q, s, "evidence.added", "control", c.id); });
    revalidatePath("/app/readiness", "layout"); return { ok: "The file has been added and encrypted." };
  });
}
export async function deleteEvidence(_: FormState, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg([...STAFF]); await dbFor(s, async (q) => { await q("delete from ce_evidence where id = $1", [id(f, "id")]); await audit(q, s, "evidence.deleted", "evidence", str(f, "id")); }); revalidatePath("/app/readiness", "layout"); return { ok: "Deleted." }; }); }
export async function addCeAction(_: FormState, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg([...STAFF]), c = controlById(str(f, "control")); if (!c) throw new UserError("Choose an item."); await dbFor(s, async (q) => { await q("insert into ce_actions (org_id, control_id, title, owner, due_on) values ($1,$2,$3,$4,$5)", [s.org.id, c.id, need(f, "title", "what needs doing", 200), str(f, "owner", 120), date(f, "due", "a due date")]); await audit(q, s, "readiness.action_added", "control", c.id); }); revalidatePath("/app/readiness", "layout"); return { ok: "Added." }; }); }
export async function completeCeAction(_: FormState, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg([...STAFF]); await dbFor(s, async (q) => { await q("update ce_actions set done_at = now() where id = $1", [id(f, "id")]); await audit(q, s, "readiness.action_done", "action", str(f, "id")); }); revalidatePath("/app/readiness", "layout"); return { ok: "Marked as done." }; }); }

// Administration
export async function saveSettings(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireOrg(["org_admin"]), n = (k: string, lo: number, hi: number, what: string) => { const v = Number(str(f, k)); if (!Number.isInteger(v) || v < lo || v > hi) throw new UserError(`${what} must be between ${lo} and ${hi}.`); return v; };
    await dbFor(s, async (q) => { await q("update organisations set name = $2, sla_critical = $3, sla_high = $4, sla_medium = $5, sla_low = $6, offline_hours = $7, retention_days = $8, ai_enabled = $9, require_mfa = $10 where id = $1", [s.org.id, need(f, "name", "a name", 120), n("critical", 1, 365, "Days for critical findings"), n("high", 1, 365, "Days for high findings"), n("medium", 1, 365, "Days for medium findings"), n("low", 1, 365, "Days for low findings"), n("offline", 1, 720, "Hours before offline"), n("retention", 30, 2555, "Days to keep history"), f.get("ai") === "on", f.get("mfa") === "on"]); await audit(q, s, "settings.updated", "organisation", s.org.id, { ai: f.get("ai") === "on", mfa: f.get("mfa") === "on" }); });
    revalidatePath("/app", "layout"); return { ok: "Settings saved. New due dates apply to findings from now on." };
  });
}
export async function invite(_: FormState, f: FormData): Promise<FormState> {
  return run(async () => {
    const s = await requireOrg(["org_admin"]), mail = email(f), role = str(f, "role"), token = newToken(); if (!["org_admin", "technician", "auditor"].includes(role)) throw new UserError("Choose a role."); await rateLimit(`invites:${s.org.id}`, 50, 3600);
    await dbFor(s, async (q) => { await q("delete from invitations where org_id = $1 and email = $2 and accepted_at is null", [s.org.id, mail]); await q("insert into invitations (org_id, email, role, token_hash, invited_by, expires_at) values ($1,$2,$3,$4,$5, now() + interval '7 days')", [s.org.id, mail, role, hashToken(token), s.userId]); await audit(q, s, "member.invited", "member", null, { role }); });
    revalidatePath("/app/settings"); return { ok: "Send this link to the person yourself. It works once, for 7 days.", data: { link: `${appUrl()}/invite/${token}` } };
  });
}
export async function changeRole(_: FormState, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(["org_admin"]), u = id(f, "user"), role = str(f, "role"); if (!["org_admin", "technician", "auditor", "remove"].includes(role)) throw new UserError("Choose a role."); await dbFor(s, async (q) => { await q(role === "remove" ? "delete from memberships where org_id = $1 and user_id = $2" : "update memberships set role = $3 where org_id = $1 and user_id = $2", role === "remove" ? [s.org.id, u] : [s.org.id, u, role]); await audit(q, s, role === "remove" ? "member.removed" : "member.role_changed", "member", u, { role }); }); revalidatePath("/app/settings"); return { ok: role === "remove" ? "Removed." : `Now ${roleLabel[role as "auditor"]}.` }; }); }

// Assistant and contact
export async function ask(_: FormState, f: FormData): Promise<FormState> { return run(async () => { const s = await requireOrg(), job = str(f, "job") as Job, cve = str(f, "cve").toUpperCase(); if (!Object.hasOwn(jobs, job)) throw new UserError("Choose what you need."); if (needsCve(job) && !/^CVE-\d{4}-\d{4,}$/.test(cve)) throw new UserError("Enter a CVE number, for example CVE-2025-0411."); return { ok: "Ready.", data: await answer(s, job, needsCve(job) ? cve : undefined) }; }); }
export async function contact(_: FormState, f: FormData): Promise<FormState> { return run(async () => { if (str(f, "website")) return { ok: "Thank you. Your message has been received." }; await rateLimit(`contact:${(await clientInfo()).ip}`, 5, 3600); const v = [need(f, "name", "your name", 120), email(f), str(f, "company", 160), need(f, "message", "a message", 4000)]; await asService((q) => q("insert into contact_messages (name, email, company, message) values ($1,$2,$3,$4)", v)); return { ok: "Thank you. Your message has been received." }; }); }
