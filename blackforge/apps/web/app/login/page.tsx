"use client";
import { Eye, EyeOff } from "lucide-react";
import { useEffect, useState } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { CodeForm, Enrol, auth } from "@/components/authenticator";
import { Client } from "@/components/client";
import { Loading } from "@/components/logo";
import { Button, Field, IconButton, Input, Notice } from "@/components/ui";

type State = { stage: "password" | "code" | "enrol" | "done"; email?: string; factors?: { id: string; name?: string }[] };
const leave = () => { const n = new URLSearchParams(location.search).get("next") ?? "/"; location.assign(/^\/(?![/\\])/.test(n) ? n : "/"); };
export default function Login() { return <Client><Form /></Client>; }
function Form() {
  const [s, set] = useState<State | null>(null), [email, setEmail] = useState(""), [pw, setPw] = useState(""), [show, setShow] = useState(false), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const load = () => fetch("/api/auth/state", { cache: "no-store" }).then((r) => r.json()).then((d: State) => { if (d.stage === "done") leave(); else set(d); }).catch(() => set({ stage: "password" }));
  useEffect(() => { void load(); }, []);
  const restart = async () => { await auth("logout").catch(() => {}); setPw(""); setError(""); set({ stage: "password" }); };
  if (!s) return <Loading label="Checking your session" />;
  if (s.stage === "code") return <AuthFrame title="Enter your code" sub="Open your authenticator app and enter the current code for BLACKFORGE."><CodeForm factorId={s.factors?.[0]?.id ?? ""} onDone={leave} submit="Sign in" /><Button kind="quiet" className="mt-3 w-full" onClick={() => void restart()}>Use a different account</Button></AuthFrame>;
  if (s.stage === "enrol") return <AuthFrame title="Set up two-step sign-in" sub="Every account needs it. Scan this code with an authenticator app, then enter the six digits it shows."><Enrol onDone={leave} /><Button kind="quiet" className="mt-3 w-full" onClick={() => void restart()}>Cancel</Button></AuthFrame>;
  return (
    <AuthFrame title="Sign in">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); setBusy(true); setError(""); auth("login", { email, password: pw }).then(load).catch((x: Error) => setError(x.message)).finally(() => { setBusy(false); setPw(""); }); }}>
        <Field label="Email" required>{(p) => <Input {...p} type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} className="h-11!" />}</Field>
        <Field label="Password" required>{(p) => <span className="relative block"><Input {...p} type={show ? "text" : "password"} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} className="h-11! pr-12" /><IconButton icon={show ? EyeOff : Eye} label={show ? "Hide password" : "Show password"} className="absolute! right-1 top-1" onClick={() => setShow(!show)} /></span>}</Field>
        {error && <Notice tone="crit">{error}</Notice>}
        <Button kind="primary" type="submit" busy={busy} className="h-11 w-full">Continue</Button>
      </form>
      <p className="mt-6 text-label text-ink-3">BLACKFORGE is invitation only. Ask your administrator for access or a password reset.</p>
    </AuthFrame>
  );
}
