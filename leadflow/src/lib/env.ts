/** Process configuration. Secrets arrive as environment variables (Key Vault references in Azure). */
import "@/lib/setup";

const bool = (v: string | undefined) => v === "true" || v === "1";

export const env = {
  get leadflowEnv() { return (process.env.LEADFLOW_ENV ?? "development") as "development" | "test" | "production"; },
  get isProd() { return this.leadflowEnv === "production"; },
  /** "entra" (default in production) or "dev" (local sign-in page with a role picker; refused in production). */
  get authMode() {
    const m = process.env.AUTH_MODE ?? (this.isProd ? "entra" : "dev");
    if (m === "dev" && this.isProd) throw new Error("AUTH_MODE=dev is not permitted when LEADFLOW_ENV=production");
    return m as "entra" | "dev";
  },
  get baseUrl() { return process.env.APP_BASE_URL ?? "http://localhost:3000"; },
  get sessionSecret() {
    const s = process.env.SESSION_SECRET;
    if (s && s.length >= 32) return s;
    if (this.isProd) throw new Error("SESSION_SECRET (>= 32 chars) is required in production");
    return "leadflow-development-session-secret-not-for-production";
  },
  get tenantId() { return process.env.ENTRA_TENANT_ID ?? ""; },
  get clientId() { return process.env.ENTRA_CLIENT_ID ?? ""; },
  get clientSecret() { return process.env.ENTRA_CLIENT_SECRET; },
  get clientCertThumbprint() { return process.env.ENTRA_CLIENT_CERT_THUMBPRINT_SHA256; },
  get clientCertPrivateKey() { return process.env.ENTRA_CLIENT_CERT_PRIVATE_KEY; },
  /** Optional second app registration used only for unattended (client-credentials) access to Graph and Dataverse. When unset the sign-in registration is used for both. */
  get serviceClientId() { return process.env.ENTRA_SERVICE_CLIENT_ID ?? ""; },
  get serviceClientSecret() { return process.env.ENTRA_SERVICE_CLIENT_SECRET; },
  get serviceCertThumbprint() { return process.env.ENTRA_SERVICE_CERT_THUMBPRINT_SHA256; },
  get serviceCertPrivateKey() { return process.env.ENTRA_SERVICE_CERT_PRIVATE_KEY; },
  /** Hard environment gate for Dynamics writes. Off unless explicitly set; a UI setting alone cannot enable writes. */
  get dynamicsWriteEnabled() { return bool(process.env.DYNAMICS_WRITE_ENABLED); },
  get workerSecret() { return process.env.WORKER_SECRET ?? ""; },
  /** Bearer token a GET-only scheduler (Vercel scheduled jobs) sends to /api/internal/tick. */
  get cronSecret() { return process.env.CRON_SECRET ?? ""; },
  get aiEndpoint() { return process.env.AZURE_OPENAI_ENDPOINT ?? ""; },
  get aiDeployment() { return process.env.AZURE_OPENAI_DEPLOYMENT ?? ""; },
  get aiApiKey() { return process.env.AZURE_OPENAI_API_KEY ?? ""; },
  get aiApiVersion() { return process.env.AZURE_OPENAI_API_VERSION ?? ""; },
};
