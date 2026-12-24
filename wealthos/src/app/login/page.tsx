import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthFrame } from "@/components/shell/auth-frame";
import { appMode } from "@/lib/env";
import { getContext } from "@/lib/session";
import { SignInForm } from "./form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  const mode = appMode();
  if (mode === "unconfigured") redirect("/setup");
  if (mode === "demo" || (await getContext())) redirect("/");
  return (
    <AuthFrame title="Sign in" description="This is a private workspace. Accounts are created by the owner; there is no public registration.">
      <SignInForm />
    </AuthFrame>
  );
}
