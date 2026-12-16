import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/shell/auth-frame";
import { appMode } from "@/lib/env";
import { VerifyForm } from "../form";
import { signOut } from "../actions";

export const metadata: Metadata = { title: "Two-step verification" };

export default function VerifyPage() {
  if (appMode() !== "supabase") redirect("/");
  return (
    <AuthFrame title="Two-step verification" description="Enter the code from your authenticator app to finish signing in.">
      <VerifyForm />
      <form action={signOut} className="mt-4 text-center">
        <button type="submit" className="text-[13px] text-ink-3 underline underline-offset-2 hover:text-ink">
          Use a different account
        </button>
      </form>
    </AuthFrame>
  );
}
