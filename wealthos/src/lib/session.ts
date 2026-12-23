import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { appMode, env } from "./env";
import { DemoStore } from "./data/demo-store";
import { SupabaseStore } from "./data/supabase-store";
import type { Store } from "./data/store";
import { createUserClient } from "./supabase/server";

export interface AppContext {
  mode: "supabase" | "demo";
  email: string;
  store: Store;
}

/**
 * Resolves who is making this request and returns a Store scoped to them.
 * Returns null when nobody is signed in. Called by every page, Server Action
 * and Route Handler: authorisation never relies on the proxy alone.
 */
export const getContext = cache(async (): Promise<AppContext | null> => {
  const mode = appMode();
  if (mode === "demo") return { mode, email: "demo@example.com", store: new DemoStore() };
  if (mode === "unconfigured") return null;

  const supabase = await createUserClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  const email = (data.user.email ?? "").toLowerCase();
  const allowed = env.allowedEmails();
  if (allowed.length > 0 && !allowed.includes(email)) return null;

  // If a second factor is enrolled, the session must have passed it.
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") return null;

  return { mode, email, store: new SupabaseStore(supabase, data.user.id) };
});

/** For pages: redirects to setup or sign-in when there is no valid session. */
export async function requireContext(): Promise<AppContext> {
  if (appMode() === "unconfigured") redirect("/setup");
  const ctx = await getContext();
  if (!ctx) redirect("/login");
  return ctx;
}

/** For actions and route handlers: throws instead of redirecting. */
export async function requireContextOrThrow(): Promise<AppContext> {
  const ctx = await getContext();
  if (!ctx) throw new Error("Not signed in");
  return ctx;
}
