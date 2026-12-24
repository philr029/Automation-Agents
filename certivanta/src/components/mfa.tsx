"use client";
import { useState } from "react";
import { ActionForm, Input, type FormAction } from "./client";
export function MfaSetup({ secret, qr, action }: { secret: string; qr: string; action: FormAction }) {
  const [codes, set] = useState<string[]>();
  if (codes) return <div role="status"><p className="font-display font-semibold">Save these recovery codes now</p><p className="mt-1 text-muted">Each one works once if you lose your phone. We cannot show them again.</p><ul className="my-4 grid grid-cols-2 gap-2 rounded-panel bg-sunken p-4 font-mono">{codes.map((c) => <li key={c}>{c}</li>)}</ul><a className="btn btn-primary" href="/app">I have saved them</a></div>;
  return <div className="grid gap-6 sm:grid-cols-[11rem_1fr]">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={qr} alt="QR code for your authenticator app" width={176} height={176} className="rounded bg-white" /><div><p>Scan this with an authenticator app, or type this key:</p><p className="my-2 break-all font-mono text-[0.9rem]">{secret}</p><ActionForm action={action} submit="Turn on" hideOk onDone={(s) => set(s.data as string[])}><Input name="code" label="Six-digit code" inputMode="numeric" autoComplete="one-time-code" required /></ActionForm></div></div>;
}
