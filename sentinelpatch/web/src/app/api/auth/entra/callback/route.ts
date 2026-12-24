import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { clientInfo, createSession, getSession } from "@/lib/auth";
import { decrypt, safeEqual } from "@/lib/crypto";
import { asService } from "@/lib/db";
import { redeem } from "@/lib/entra";
import { appUrl } from "@/lib/env";
import { rateLimit } from "@/lib/ratelimit";
const back = (e: string) => NextResponse.redirect(`${appUrl()}/login?error=${e}`);
export async function GET(req: Request) {
  const u = new URL(req.url).searchParams, jar = await cookies(), raw = jar.get("sp_entra")?.value; jar.delete({ name: "sp_entra", path: "/api/auth/entra" });
  try {
    await rateLimit(`entra:${(await clientInfo()).ip}`, 40, 900);
    if (!raw || u.get("error")) return back("entra"); const c = JSON.parse(decrypt(raw));
    if (!safeEqual(c.state, u.get("state") ?? "") || Date.now() - c.at > 600_000 || !u.get("code")) return back("entra");
    const e = await redeem(u.get("code")!, c.verifier, c.nonce);
    if (c.link) {
      const me = await getSession(); if (!me || me.userId !== c.link || (me.mfaEnabled && !me.mfaPassed)) return back("entra");
      await asService(async (q) => { await q("update users set entra_tid = $2, entra_oid = $3 where id = $1", [me.userId, e.tid, e.oid]); if (me.org?.role === "org_admin" && !me.provider) await q("update organisations set entra_tid = $2 where id = $1 and entra_tid is null and not exists (select 1 from organisations where entra_tid = $2)", [me.org.id, e.tid]); await q("insert into audit_log (org_id, user_id, actor, action) values ($1,$2,$3,'entra.connected')", [me.org?.id ?? null, me.userId, me.name]); });
      return NextResponse.redirect(`${appUrl()}/account?entra=connected`);
    }
    // An account is recognised by its tenant and object number, never by email alone. A first sign-in is linked by email only when that tenant is connected
    // and the person belongs to no other organisation, so one customer can never sign in as somebody who also works for another.
    const user = await asService(async (q) => {
      const [known] = await q("select id, disabled_at, mfa_enabled from users where entra_tid = $1 and entra_oid = $2", [e.tid, e.oid]); if (known) return known;
      const [org] = await q("select id from organisations where entra_tid = $1", [e.tid]); if (!org || !e.email) return null;
      const [u2] = await q("update users u set entra_tid = $1, entra_oid = $2 where email = $3 and entra_oid is null and exists (select 1 from memberships m where m.user_id = u.id and m.org_id = $4 and m.active) and not exists (select 1 from memberships m where m.user_id = u.id and m.org_id <> $4) and not exists (select 1 from provider_members p where p.user_id = u.id) returning id, disabled_at, mfa_enabled", [e.tid, e.oid, e.email, org.id]); return u2 ?? null;
    });
    if (!user || user.disabled_at) return back("entra-unknown");
    await createSession(user.id, e.mfa);
    await asService((q) => q("insert into audit_log (org_id, user_id, actor, action) select (select org_id from memberships where user_id = $1 limit 1), $1, $2, 'signed_in.entra'", [user.id, e.name || e.email]));
    return NextResponse.redirect(`${appUrl()}/app`);
  } catch (e) { console.error("entra sign-in failed", (e as Error).message); return back("entra"); }
}
