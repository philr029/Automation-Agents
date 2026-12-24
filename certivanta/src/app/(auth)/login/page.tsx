import Link from "next/link";
import { ActionForm, Input } from "@/components/client";
import { Note } from "@/components/ui";
import { demoMode } from "@/lib/brand";
import { configured } from "@/lib/oauth";
import { demoAccounts } from "@/lib/seed";
import { demoLogin, login } from "../actions";
export const metadata = { title: "Client login", robots: { index: false } };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const p = await searchParams, msg = p.confirmed ? "Email confirmed. You can sign in now." : p.reset ? "Password changed. Sign in with the new one." : p.out ? "You have signed out." : null;
  return <div className="grid gap-12 lg:grid-cols-[minmax(0,26rem)_1fr]">
    <div><h1>Sign in</h1><div className="mt-6 grid gap-5">{msg && <Note tone="good" role="status">{msg}</Note>}{p.error && <Note tone="bad" role="alert">{p.error === "unlinked" ? "That account is not linked yet. Sign in with your password, then link it under Security." : "Sign-in did not complete. Please try again."}</Note>}
      <ActionForm action={login} submit="Sign in"><Input name="email" type="email" label="Email" autoComplete="username" required /><Input name="password" type="password" label="Password" autoComplete="current-password" required /></ActionForm>
      <p><Link className="link" href="/reset">Forgotten your password?</Link></p>
      {(["microsoft", "google"] as const).filter(configured).map((x) => <a key={x} className="btn btn-secondary" href={`/api/auth/${x}/start`}>Continue with {x === "microsoft" ? "Microsoft" : "Google"}</a>)}
      <p className="text-muted">New here? <Link className="link" href="/register">Create an account</Link></p></div></div>
    {demoMode() && <section aria-labelledby="demo"><h2 id="demo">Try the demo</h2><p className="mt-1 max-w-xl text-muted">Harbourline Logistics Ltd is fictional. Choose a role to see what that person sees. This list only appears in demo mode.</p>
      <ul className="mt-4 divide-y border-y">{[...demoAccounts, { email: "admin@brightwell.example", name: "Helen Okafor", label: "Another organisation", does: "Brightwell Dental Group, to check separation" }].map((a) => <li key={a.email} className="flex items-center justify-between gap-4 py-2.5"><div className="min-w-0"><p className="font-display font-medium">{a.label}</p><p className="small">{a.name}. {a.does}.</p></div><ActionForm action={demoLogin} inline kind="secondary" submit={<>Open<span className="sr-only"> as {a.label}</span></>}><input type="hidden" name="email" value={a.email} /></ActionForm></li>)}</ul></section>}
  </div>;
}
