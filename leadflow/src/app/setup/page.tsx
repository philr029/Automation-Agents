import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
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

const STEPS = [["Add the settings", "On the hosting platform"], ["Redeploy", "So the settings take effect"], ["Sign in", "With your Microsoft account"]];

/**
 * Shown for every page while required production settings are missing (see proxy.ts).
 * Lists setting names only, never values, and reads no data. Designed in the Figma file
 * "PR AI — Connect website" (frame "PR AI — Connect / Set-up needed (1440)", node 15:231).
 */
export default function Setup() {
  const missing = missingSettings();
  if (!missing.length) redirect("/");
  return (
    <div className="min-h-screen bg-page text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex w-full max-w-[1440px] items-center justify-between gap-4 px-5 py-4 sm:px-10 lg:py-5 xl:px-[120px]">
          <span className="flex items-center gap-2 text-lg tracking-[-0.01em] text-ink-2"><Logo compact /><span>{brand.product}</span></span>
          <span className="rounded-full bg-warning-soft px-2.5 py-1 text-xs leading-tight font-semibold text-warning">Set-up needed</span>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-[800px] flex-col gap-8 px-5 pt-10 pb-16 sm:gap-10 lg:pt-[88px] lg:pb-28">
        <div className="flex flex-col gap-5">
          <p className="text-[13px] leading-tight font-semibold tracking-[0.08em] text-accent uppercase">Almost there</p>
          <h1 className="text-[32px] leading-[1.08] font-bold tracking-[-0.03em] text-balance sm:text-[40px] lg:text-5xl">{brand.product} is deployed, <span className="sm:block">but not set up yet.</span></h1>
          <p className="text-[17px] leading-[1.55] text-ink-2 lg:text-lg">The application is running, but it will not open until the settings below are added on the hosting platform as environment variables. Nothing is stored and nobody can sign in until then.</p>
        </div>
        <ol className="grid gap-3 sm:grid-cols-3 sm:gap-4">
          {STEPS.map(([title, text], i) => (
            <li key={title} className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4">
              <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-semibold ${i === 0 ? "bg-accent text-accent-ink" : "bg-surface-2 text-ink-2"}`}>{i + 1}</span>
              <span><span className="block text-[15px] leading-tight font-semibold">{title}</span><span className="mt-0.5 block text-[13px] leading-snug text-ink-2">{text}</span></span>
            </li>
          ))}
        </ol>
        <section aria-labelledby="missing" className="overflow-hidden rounded-[20px] border border-line bg-surface shadow-[0_8px_24px_rgba(0,0,0,0.05)]">
          <div className="flex items-center justify-between gap-4 px-5 py-5 sm:px-7">
            <h2 id="missing" className="text-lg leading-tight font-semibold">Missing settings</h2>
            <span className="rounded-full bg-warning-soft px-2.5 py-1 text-xs leading-tight font-semibold text-warning">{missing.length} to add</span>
          </div>
          <ul>
            {missing.map((name) => (
              <li key={name} className="flex flex-col gap-2 border-t border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-7">
                <code className="self-start rounded-lg bg-surface-2 px-2.5 py-1 font-mono text-[13px] font-medium break-all text-ink">{name}</code>
                <span className="text-[15px] leading-snug text-ink-2 sm:text-right">{WHAT[name] ?? ""}</span>
              </li>
            ))}
          </ul>
          <p className="border-t border-line bg-surface-2 px-5 py-5 text-sm leading-normal text-ink-2 sm:px-7">Step-by-step instructions are in <code className="font-mono text-[13px]">docs/DEPLOYMENT-VERCEL.md</code> in the repository. Generate the secrets yourself and never share them.</p>
        </section>
        <p><Link href="/welcome" className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-accent hover:underline">See what {brand.product} is<ArrowRight size={16} aria-hidden /></Link></p>
      </main>
    </div>
  );
}
