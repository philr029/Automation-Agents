import { redirect } from "next/navigation";
import { devSignIn } from "@/app/actions";
import { Logo } from "@/components/logo";
import { brand } from "@/lib/brand";
import { env } from "@/lib/env";
import { getUser } from "@/lib/session";
import { ROLES, ROLE_LABELS } from "@/domain/types";

export const dynamic = "force-dynamic";
const ERRORS: Record<string, string> = {
  no_role: "Your account is not assigned a role for this application. Ask an administrator to assign you one in Microsoft Entra ID.",
  wrong_tenant: "Sign in with your organisation account.", state: "The sign-in attempt expired. Please try again.", signin_failed: "Sign-in could not be completed. Please try again.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getUser()) redirect("/");
  const { error } = await searchParams;
  const dev = env.authMode === "dev";
  return (
    <main className="grid min-h-screen place-items-center bg-page p-6">
      <div className="card w-full max-w-sm p-6">
        <Logo compact />
        <h1 className="mt-3 text-lg font-semibold">{brand.product}</h1>
        <p className="mt-1 text-sm font-medium text-ink-2">{brand.tagline}</p>
        <p className="mt-1 text-sm text-slate-600">CRM integration, WordPress plugins and lead automation for Dynamics 365. Internal use only.</p>
        {error && <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">{ERRORS[error] ?? ERRORS.signin_failed}</p>}
        {dev ? (
          <form action={devSignIn} className="mt-5 space-y-3">
            {env.isDemo
              ? <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"><b>Demo.</b> Everything here is synthetic and nothing is connected to a real system. Pick any role to look around. Changes are temporary and the demo resets itself.</p>
              : <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900"><b>Development sign-in.</b> Microsoft Entra ID is not configured in this environment. This page is refused when LEADFLOW_ENV=production.</p>}
            <label className="block"><span className="label">Sign in as</span>
              <select name="role" className="input" defaultValue="admin">{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select>
            </label>
            <label className="block"><span className="label">Department (optional)</span>
              <input name="department" className="input" maxLength={80} placeholder="Leave blank for all departments" />
              <span className="mt-1 block text-xs text-slate-500">Reviewer, manager and viewer sign-ins are then limited to that department, as they would be with an Entra department role.</span>
            </label>
            <button className="btn btn-primary w-full">{env.isDemo ? "Open the demo" : "Continue"}</button>
          </form>
        ) : (<a href="/api/auth/login" className="btn btn-primary mt-5 w-full">Sign in with Microsoft</a>)}
        <p className="mt-4 text-center text-xs text-ink-2"><a href="/install" className="underline hover:text-ink">Install as an app on this device</a> · <a href="/welcome" className="underline hover:text-ink">What is {brand.product}?</a></p>
      </div>
    </main>
  );
}
