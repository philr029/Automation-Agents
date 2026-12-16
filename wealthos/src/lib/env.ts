import "server-only";

/**
 * Server-side environment access. Nothing here is exposed to the browser:
 * the app never ships a Supabase key or an AI key to the client.
 */

const get = (k: string): string | undefined => {
  const v = process.env[k];
  return v && v.trim() !== "" ? v.trim() : undefined;
};

export const env = {
  supabaseUrl: () => get("SUPABASE_URL"),
  supabasePublishableKey: () => get("SUPABASE_PUBLISHABLE_KEY"),
  /** Service-role key. Used ONLY by scheduled jobs, which have no user session. */
  supabaseSecretKey: () => get("SUPABASE_SECRET_KEY"),
  demoMode: () => get("WEALTHOS_DEMO_MODE") === "true",
  /** Comma-separated emails allowed to sign in. Empty = any existing Supabase user. */
  allowedEmails: () =>
    (get("ALLOWED_EMAILS") ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  cronSecret: () => get("CRON_SECRET"),
  anthropicKey: () => get("ANTHROPIC_API_KEY"),
  openaiKey: () => get("OPENAI_API_KEY"),
  geminiKey: () => get("GEMINI_API_KEY"),
  anthropicModel: () => get("ANTHROPIC_MODEL") ?? "claude-opus-5-5",
  openaiModel: () => get("OPENAI_MODEL"),
  geminiModel: () => get("GEMINI_MODEL"),
  notifyWebhookUrl: () => get("NOTIFY_WEBHOOK_URL"),
};

export type AppMode = "supabase" | "demo" | "unconfigured";

/**
 * Supabase wins when configured. Demo mode must be switched on explicitly and
 * only ever serves synthetic data. With neither, the app shows a setup screen
 * rather than guessing.
 */
export function appMode(): AppMode {
  if (env.supabaseUrl() && env.supabasePublishableKey()) return "supabase";
  if (env.demoMode()) return "demo";
  return "unconfigured";
}
