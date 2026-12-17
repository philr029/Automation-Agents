import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { env } from "@/lib/env";
import { beginLogin } from "@/lib/entra";
import { clientIp, rateLimit } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (env.authMode !== "entra") redirect("/login");
  if (!rateLimit(`login:${clientIp(req.headers)}`, 20, 60_000).ok) return new Response("Too many attempts", { status: 429 });
  const { url, state, verifier } = await beginLogin();
  (await cookies()).set("lf_auth", JSON.stringify({ state, verifier }), { httpOnly: true, secure: env.baseUrl.startsWith("https://"), sameSite: "lax", path: "/api/auth", maxAge: 600 });
  redirect(url);
}
