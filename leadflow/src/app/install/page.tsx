import type { Metadata } from "next";
import Link from "next/link";
import { InstallButton } from "@/components/app-install";
import { Logo } from "@/components/logo";
import { brand } from "@/lib/brand";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Install the app" };
export const dynamic = "force-dynamic";

const STEPS: { device: string; browser: string; steps: string[] }[] = [
  { device: "iPhone or iPad", browser: "Safari", steps: ["Open this page in Safari.", "Tap the Share button.", "Choose “Add to Home Screen”, then “Add”."] },
  { device: "Android phone or tablet", browser: "Chrome", steps: ["Open this page in Chrome.", "Tap “Install the app” above, or open the ⋮ menu.", "Choose “Install app” (or “Add to Home screen”) and confirm."] },
  { device: "Windows or Mac", browser: "Edge or Chrome", steps: ["Open this page in Edge or Chrome.", "Select “Install the app” above, or the install icon at the right of the address bar.", "Confirm. The app opens in its own window and is added to the Start menu or Applications."] },
  { device: "Mac", browser: "Safari", steps: ["Open this page in Safari.", "Choose File, then “Add to Dock”.", "Confirm. The app appears in the Dock."] },
];

/**
 * The address to give staff. It shows how to install and holds no data, so it needs no sign-in;
 * the installed app asks for the usual sign-in when opened.
 */
export default function Install() {
  const url = `${env.baseUrl.replace(/\/$/, "")}/install`;
  return (
    <main className="min-h-screen bg-page px-4 py-8">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="card p-6">
          <Logo compact />
          <h1 className="mt-3 text-xl font-semibold text-ink">Install {brand.product}</h1>
          <p className="mt-1 text-sm text-ink-2">Add the application to your phone, tablet or computer. It opens in its own window with its own icon, and asks for your organisation sign-in as usual. Internal use only.</p>
          <div className="mt-4"><InstallButton /></div>
          <dl className="mt-5 border-t border-line pt-4 text-sm">
            <dt className="label">Address for installing</dt>
            <dd className="mt-1 rounded-lg border border-line bg-surface-2 px-3 py-2 font-mono text-[13px] break-all text-ink select-all">{url}</dd>
          </dl>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {STEPS.map((s) => (
            <section key={`${s.device}-${s.browser}`} className="card p-5">
              <h2 className="text-sm font-semibold text-ink">{s.device}</h2>
              <p className="text-xs text-ink-2">{s.browser}</p>
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-ink-2">{s.steps.map((t) => <li key={t}>{t}</li>)}</ol>
            </section>
          ))}
        </div>
        <div className="card p-5 text-sm text-ink-2">
          <h2 className="text-sm font-semibold text-ink">Good to know</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li>The app needs a connection. It keeps no enquiries or customer details on your device.</li>
            <li>It updates itself: there is nothing to download again when a new version is released.</li>
            <li>Removing it is the same as removing any other app and deletes nothing from the system.</li>
            <li>On a device managed by your organisation, installing may be controlled by your IT team.</li>
          </ul>
          <p className="mt-4"><Link href="/" className="underline hover:text-ink">Open the application</Link></p>
        </div>
      </div>
    </main>
  );
}
