import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { brand } from "@/lib/brand";
import { missingSettings } from "@/lib/setup";

export const metadata: Metadata = { title: "Set-up needed" };
export const dynamic = "force-dynamic";

const WHAT: Record<string, string> = {
  DATABASE_URL: "PostgreSQL connection string (pooled, TLS)",
  APP_BASE_URL: "The https address of this deployment, no trailing slash",
  SESSION_SECRET: "Random string, at least 32 characters",
  LEADFLOW_ENCRYPTION_KEY: "32 random bytes, base64",
  ENTRA_TENANT_ID: "Microsoft Entra tenant ID",
  ENTRA_CLIENT_ID: "Entra app registration (client) ID",
  ENTRA_CLIENT_SECRET: "Entra client secret, or the certificate pair instead",
};

/**
 * Shown for every page while required production settings are missing (see proxy.ts).
 * Lists setting names only, never values, and reads no data.
 */
export default function Setup() {
  const missing = missingSettings();
  if (!missing.length) redirect("/");
  return (
    <main className="min-h-screen bg-page px-4 py-8">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="card p-6">
          <Logo compact />
          <h1 className="mt-3 text-xl font-semibold text-ink">{brand.product} is deployed but not set up yet</h1>
          <p className="mt-1 text-sm text-ink-2">The application is running, but it will not open until the settings below are added on the hosting platform as environment variables. Nothing is stored and nobody can sign in until then.</p>
        </div>
        <div className="card p-6">
          <h2 className="text-sm font-semibold text-ink">Missing settings ({missing.length})</h2>
          <ul className="mt-3 divide-y divide-line text-sm">
            {missing.map((name) => (
              <li key={name} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                <code className="break-all font-mono text-ink">{name}</code>
                <span className="text-ink-2 sm:text-right">{WHAT[name] ?? ""}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-ink-2">Add them, then redeploy. Step-by-step instructions are in <code className="font-mono">docs/DEPLOYMENT-VERCEL.md</code> in the repository. Generate the secrets yourself and never share them.</p>
        </div>
        <p className="px-1 text-sm text-ink-2"><Link href="/welcome" className="font-medium text-accent hover:underline">See what {brand.product} is</Link></p>
      </div>
    </main>
  );
}
