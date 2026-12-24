import type { Metadata } from "next";
import { demoSignIn, signIn } from "@/app/actions";
import { AuthFrame } from "@/components/auth-frame";
import { ActionForm } from "@/components/form";
import { Card, Input, Notice } from "@/components/ui";
import { demoPeople } from "@/lib/demo";
import { demoMode, entraConfigured } from "@/lib/env";
export const metadata: Metadata = { title: "Sign in" };
const errors: Record<string, string> = { entra: "Microsoft sign-in did not complete. Try again.", "entra-off": "Microsoft sign-in is not set up on this service.", "entra-unknown": "That Microsoft account is not linked to a SentinelPatch account. Sign in with your password, then connect it from your account page.", demo: "The demonstration data has not been loaded yet." };
export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const sp = await searchParams;
  return <AuthFrame title="Sign in" intro="Accounts are created by invitation from your organisation or IT provider.">{sp.error && errors[sp.error] && <div className="mb-5" role="alert"><Notice tone="warn">{errors[sp.error]}</Notice></div>}
    <Card><ActionForm action={signIn} submit="Sign in"><Input label="Email" name="email" type="email" autoComplete="username" /><Input label="Password" name="password" type="password" autoComplete="current-password" /></ActionForm>{entraConfigured() && <a className="btn btn-secondary mt-4 w-full" href="/api/auth/entra/start">Sign in with Microsoft</a>}</Card>
    {demoMode() && <section className="mt-8"><h2>Try the demonstration</h2><p className="mt-1 text-muted">Fictional organisations, no password needed.</p><form action={demoSignIn} className="mt-3 grid gap-2">{demoPeople.map((p) => <button key={p.email} name="email" value={p.email} className="card flex min-h-14 flex-col items-start justify-center px-4 py-2.5 text-left hover:border-accent"><span className="font-medium">{p.label}</span><span className="small">{p.does}</span></button>)}</form></section>}</AuthFrame>;
}
