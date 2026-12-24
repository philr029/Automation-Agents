import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { encrypt, newToken } from "@/lib/crypto";
import { getSession } from "@/lib/auth";
import { authoriseUrl } from "@/lib/entra";
import { appUrl, entraConfigured } from "@/lib/env";
export async function GET(req: Request) {
  if (!entraConfigured()) return NextResponse.redirect(`${appUrl()}/login?error=entra-off`);
  const link = new URL(req.url).searchParams.get("link") === "1", me = link ? await getSession() : null; if (link && me?.email.endsWith(".example")) return NextResponse.redirect(`${appUrl()}/account`); if (link && (!me || (me.mfaEnabled && !me.mfaPassed))) return NextResponse.redirect(`${appUrl()}/login`);
  const [state, nonce, verifier] = [newToken(), newToken(), newToken()];
  (await cookies()).set("sp_entra", encrypt(JSON.stringify({ state, nonce, verifier, at: Date.now(), link: me?.userId })), { httpOnly: true, secure: appUrl().startsWith("https"), sameSite: "lax", path: "/api/auth/entra", maxAge: 600 });
  return NextResponse.redirect(authoriseUrl(state, nonce, verifier));
}
