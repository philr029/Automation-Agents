/**
 * Hosted-platform safety and first-run configuration check.
 *
 * A host that sets VERCEL (Vercel does, on every deployment) is public on the internet. Without this,
 * a deployment with no settings would run in development mode: a sign-in page with a role picker and
 * a known session secret. So on such a host an unset LEADFLOW_ENV means production.
 *
 * Imported for its side effect by every module that reads LEADFLOW_ENV directly.
 */
if (!process.env.LEADFLOW_ENV && process.env.VERCEL) process.env.LEADFLOW_ENV = "production";

/**
 * Demo mode (LEADFLOW_ENV=demo): the application runs on built-in synthetic data only. It always uses an
 * in-memory database (DATABASE_URL is ignored, so synthetic records can never reach a real one), sign-in is
 * the labelled role picker, Dynamics writes are off and every outbound connection is refused. It is chosen
 * explicitly; an unset LEADFLOW_ENV on a hosted platform still means production.
 */
export const isDemo = () => process.env.LEADFLOW_ENV === "demo";

const has = (name: string) => !!process.env[name]?.trim();

/** Names (never values) of required production settings that are missing or too short. Empty outside production. */
export function missingSettings(): string[] {
  if (process.env.LEADFLOW_ENV !== "production") return [];
  const missing: string[] = [];
  if (!has("DATABASE_URL")) missing.push("DATABASE_URL");
  if (!has("APP_BASE_URL")) missing.push("APP_BASE_URL");
  if ((process.env.SESSION_SECRET ?? "").length < 32) missing.push("SESSION_SECRET");
  if (!has("LEADFLOW_ENCRYPTION_KEY")) missing.push("LEADFLOW_ENCRYPTION_KEY");
  if (!has("ENTRA_TENANT_ID")) missing.push("ENTRA_TENANT_ID");
  if (!has("ENTRA_CLIENT_ID")) missing.push("ENTRA_CLIENT_ID");
  const cert = has("ENTRA_CLIENT_CERT_THUMBPRINT_SHA256") && has("ENTRA_CLIENT_CERT_PRIVATE_KEY");
  if (!has("ENTRA_CLIENT_SECRET") && !cert) missing.push("ENTRA_CLIENT_SECRET");
  return missing;
}
