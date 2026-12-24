import { NextResponse, type NextRequest } from "next/server";
import { createSession, getSession } from "@/lib/auth";
import { appUrl } from "@/lib/brand";
import { encrypt } from "@/lib/crypto";
import { asService } from "@/lib/db";
import { beginOAuth, configured, finishOAuth, isProvider } from "@/lib/oauth";
const to = (p: string) => NextResponse.redirect(appUrl() + p, 303);
export async function GET(req: NextRequest, { params }: { params: Promise<{ provider: string; step: string }> }) {
  const { provider: p, step } = await params; if (!isProvider(p) || !configured(p)) return to("/login?error=1");
  const s = await getSession(), full = s && (!s.mfaEnabled || s.mfaPassed) ? s : null;
  if (step === "start") {
    const m365 = req.nextUrl.searchParams.has("m365"), link = req.nextUrl.searchParams.has("link");
    // Starting a link or connection from another site would let it attach its own account, so the request must come from us.
    if ((m365 || link) && (!full || req.headers.get("sec-fetch-site") !== "same-origin")) return to("/login?error=1");
    if (m365 && (p !== "microsoft" || full!.org?.role !== "org_admin")) return to("/app?denied=1");
    return NextResponse.redirect(await beginOAuth(p, m365 ? "m365" : link ? "link" : "login", full?.userId ?? null, full?.org?.id ?? null), 303);
  }
  if (step !== "callback") return to("/login?error=1");
  try {
    const r = await finishOAuth(p, req.nextUrl.searchParams);
    if (r.purpose !== "login" && (!full || full.userId !== r.userId)) return to("/login?error=1");
    if (r.purpose === "m365") {
      if (full!.org?.role !== "org_admin" || full!.org.id !== r.orgId || !r.refreshToken) return to("/app/integrations?error=1");
      await asService(async (q) => { await q("insert into integrations (org_id, provider, mode, status, secret, connected_by, settings) values ($1,'microsoft-365','live','connected',$2,$3,$4) on conflict (org_id, provider) do update set mode = 'live', status = 'connected', secret = excluded.secret, connected_by = excluded.connected_by, settings = excluded.settings, last_error = null", [r.orgId, encrypt(r.refreshToken!), r.userId, JSON.stringify({ tenant: r.tenant })]); await q("delete from integration_checks where org_id = $1 and provider = 'microsoft-365' and is_mock", [r.orgId]); await q("insert into audit_log (org_id, user_id, actor, action, entity, entity_id) values ($1,$2,$3,'integration.connected','integrations','microsoft-365')", [r.orgId, r.userId, full!.name]); });
      return to("/app/integrations?connected=1");
    }
    if (r.purpose === "link") { await asService((q) => q("insert into user_identities (provider, subject, user_id) values ($1,$2,$3) on conflict do nothing", [p, r.subject, r.userId])); return to("/account/security?linked=1"); }
    // Only an identity the person linked while signed in can sign in. An email match alone is never enough.
    const [u] = await asService((q) => q("select u.id, u.mfa_enabled from user_identities i join users u on u.id = i.user_id where i.provider = $1 and i.subject = $2 and u.disabled_at is null", [p, r.subject]));
    if (!u) return to("/login?error=unlinked"); await createSession(u.id, !u.mfa_enabled); return to(u.mfa_enabled ? "/login/verify" : "/app");
  } catch (e) { console.error("oauth", (e as Error).message); return to("/login?error=1"); }
}
