import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/shell/auth-frame";
import { appMode } from "@/lib/env";

export const metadata: Metadata = { title: "Setup needed" };

export default function SetupPage() {
  if (appMode() !== "unconfigured") redirect("/");
  const code = "rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[12px] text-ink";
  return (
    <AuthFrame title="Setup needed" description="No database is connected yet, so there is nothing to sign in to.">
      <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed text-ink-2">
        <li>
          To connect your database, set <code className={code}>SUPABASE_URL</code> and <code className={code}>SUPABASE_PUBLISHABLE_KEY</code> and apply the migration in{" "}
          <code className={code}>supabase/migrations</code>.
        </li>
        <li>
          To explore with made-up data instead, set <code className={code}>WEALTHOS_DEMO_MODE=true</code>. Demo mode never touches real accounts.
        </li>
        <li>Restart the app. Full steps are in README.md and docs/DEPLOYMENT.md.</li>
      </ol>
    </AuthFrame>
  );
}
