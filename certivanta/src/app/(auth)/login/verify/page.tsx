import { redirect } from "next/navigation";
import { ActionForm, Input } from "@/components/client";
import { getSession } from "@/lib/auth";
import { logout, verifyMfa } from "../../actions";
export const metadata = { title: "Two-step sign-in" };
export default async function Page() { const s = await getSession(); if (!s) redirect("/login"); if (!s.mfaEnabled || s.mfaPassed) redirect("/app");
  return <div className="max-w-md"><h1>Enter your code</h1><p className="mb-6 mt-2 text-muted">Open your authenticator app and enter the six-digit code. You can use a recovery code instead.</p><ActionForm action={verifyMfa} submit="Continue"><Input name="code" label="Code" autoComplete="one-time-code" autoFocus required /></ActionForm><form action={logout} className="mt-6"><button className="link min-h-11">Use a different account</button></form></div>; }
