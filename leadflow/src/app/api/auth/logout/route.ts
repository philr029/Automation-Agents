import { redirect } from "next/navigation";
import { env } from "@/lib/env";
import { clearSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  // Same-origin only: a cross-site form cannot sign the user out.
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(env.baseUrl).origin) return new Response("Forbidden", { status: 403 });
  await clearSession();
  redirect("/login");
}
