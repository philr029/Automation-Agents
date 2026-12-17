import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/db/client";
import { safeEqual } from "@/lib/crypto";
import { env } from "@/lib/env";
import { completeLogin } from "@/lib/entra";
import { setSession } from "@/lib/session";
import { audit, getSettings } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (env.authMode !== "entra") redirect("/login");
  const url = new URL(req.url), jar = await cookies();
  let saved: { state?: string; verifier?: string } = {};
  try { saved = JSON.parse(jar.get("lf_auth")?.value ?? "{}"); } catch { /* treated as missing */ }
  jar.delete({ name: "lf_auth", path: "/api/auth" });
  const code = url.searchParams.get("code"), state = url.searchParams.get("state") ?? "";
  if (!code || !saved.state || !saved.verifier || !safeEqual(state, saved.state)) redirect("/login?error=state");
  let outcome: Awaited<ReturnType<typeof completeLogin>>;
  const db = await getDb();
  try { outcome = await completeLogin(code, saved.verifier, await getSettings(db)); } catch { outcome = { error: "signin_failed" }; }
  if (!outcome.user) { await audit(db, "anonymous", "auth.denied", null, { reason: outcome.error }); redirect(`/login?error=${outcome.error}`); }
  await setSession(outcome.user);
  await audit(db, outcome.user.email || outcome.user.id, "auth.signed_in", null, { roles: outcome.user.roles, departments: outcome.user.departments ?? [] });
  redirect("/");
}
