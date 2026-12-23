"use client";
import { useEffect, useState } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { auth } from "@/components/authenticator";
import { Client } from "@/components/client";
import { Button, Field, Input, LinkButton, Notice } from "@/components/ui";

export default function Invite() { return <Client><Form /></Client>; }
function Form() {
  const [token, setToken] = useState<string | null>(null), [name, setName] = useState(""), [pw, setPw] = useState(""), [again, setAgain] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false), [email, setEmail] = useState("");
  // The token arrives in the fragment, which browsers never send to servers. It is then removed from history.
  useEffect(() => { const t = location.hash.slice(1); setToken((old) => old || t); history.replaceState(null, "", "/invite"); }, []);
  if (email) return <AuthFrame title="Account created" sub={`Sign in as ${email} to set up two-step sign-in.`}><LinkButton kind="primary" href="/login" className="h-11 w-full">Sign in</LinkButton></AuthFrame>;
  if (token === "") return <AuthFrame title="This invitation link is incomplete" sub="Open the full link you were sent, or ask for a new one."><LinkButton href="/login">Go to sign in</LinkButton></AuthFrame>;
  const mismatch = again.length > 0 && again !== pw;
  return <AuthFrame title="Join BLACKFORGE" sub="Choose a password of at least 12 characters. A few unrelated words work well."><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (pw !== again) return; setBusy(true); setError(""); auth<{ email: string }>("accept-invite", { token, name, password: pw }).then((d) => setEmail(d.email)).catch((x: Error) => setError(x.message)).finally(() => setBusy(false)); }}>
    <Field label="Your name" required>{(p) => <Input {...p} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="h-11!" />}</Field>
    <Field label="Password" required>{(p) => <Input {...p} type="password" autoComplete="new-password" minLength={12} value={pw} onChange={(e) => setPw(e.target.value)} className="h-11!" />}</Field>
    <Field label="Password again" required error={mismatch ? "The passwords don’t match" : undefined}>{(p) => <Input {...p} type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className="h-11!" />}</Field>
    {error && <Notice tone="crit">{error}</Notice>}
    <Button kind="primary" type="submit" busy={busy} disabled={!token || mismatch} className="h-11 w-full">Create account</Button></form></AuthFrame>;
}
