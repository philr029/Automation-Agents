import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { env } from "../env";

/**
 * Supabase client bound to the signed-in user's session cookies. Every query
 * it makes runs as that user and is subject to row-level security.
 */
export async function createUserClient(): Promise<SupabaseClient> {
  const store = await cookies();
  return createServerClient(env.supabaseUrl()!, env.supabasePublishableKey()!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a Server Component, where cookies are read-only.
          // The proxy refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}

/**
 * Service-role client: bypasses row-level security. Only scheduled jobs may
 * use it, and only through SupabaseStore, which filters every query by user.
 */
export function createServiceClient(): SupabaseClient {
  const key = env.supabaseSecretKey();
  if (!key) throw new Error("SUPABASE_SECRET_KEY is not set");
  return createClient(env.supabaseUrl()!, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
