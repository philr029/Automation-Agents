import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { Client } from "@/components/client";
import { Shell } from "@/components/shell/shell";
import { Mark } from "@/components/logo";
import { MeProvider, type Me } from "@/lib/me";
import { API, currentToken } from "@/lib/server/session";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const token = await currentToken();
  // Rotated tokens can only be stored by a route handler, so an expired session is renewed there.
  if (!token) redirect(`/api/auth/continue?next=${encodeURIComponent((await headers()).get("x-bf-path") ?? "/")}`);
  let r: Response | null = null;
  try { r = await fetch(`${API()}/v1/me`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" }); } catch { /* shown below */ }
  if (r && (r.status === 401 || r.status === 403)) redirect("/login");
  if (!r?.ok) return <main className="grid min-h-dvh place-items-center p-6"><div className="max-w-sm"><Mark size={32} /><h1 className="mt-4 text-title">BLACKFORGE can’t reach its API</h1><p className="mt-2 text-ink-2">Your data has not changed. This usually clears within a minute.</p><a href="/" className="mt-4 inline-block text-cyan underline">Try again</a></div></main>;
  const me = (await r.json()) as Me;
  return <Client><MeProvider value={me}><Shell>{children}</Shell></MeProvider></Client>;
}
