"use client";
/* eslint-disable @next/next/no-img-element */
import { useState } from "react";
import { confirmMfa, startMfa } from "@/app/actions";
import { ActionForm } from "@/components/form";
import { Input } from "@/components/ui";
export function MfaSetup() {
  const [d, set] = useState<{ secret: string; qr: string; proof: string } | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  if (!d) return <><button className="btn btn-primary" disabled={busy} onClick={async () => { setBusy(true); const r = await startMfa(); setBusy(false); if ("error" in r) setErr(r.error); else set(r); }}>Set up two-step sign-in</button>{err && <p role="alert" className="mt-3 text-sm font-medium text-critical">{err}</p>}</>;
  return <div className="grid gap-5 sm:grid-cols-[14rem_1fr]"><img src={d.qr} alt="Code to scan with an authenticator app" width={220} height={220} className="rounded-lg bg-white" /><div><p>Scan this with an authenticator app. If you cannot scan it, type this key:</p><p className="my-3 break-all font-mono text-sm" data-testid="secret">{d.secret}</p><ActionForm action={confirmMfa} submit="Turn on" hidden={{ secret: d.secret, proof: d.proof }}><Input label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} /></ActionForm></div></div>;
}
