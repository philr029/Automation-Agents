"use client";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { Button, CopyButton, Field, Input, Notice, Skeleton } from "./ui";

export async function auth<T = any>(action: string, body: object = {}): Promise<T> {
  const r = await fetch(`/api/auth/${action}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const d = await r?.json().catch(() => ({}));
  if (!r?.ok) throw new Error(d?.detail ?? "Could not reach BLACKFORGE. Check your connection.");
  return d as T;
}
export function CodeForm({ factorId, onDone, submit = "Verify" }: { factorId: string; onDone: () => void; submit?: string }) {
  const [code, set] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false); const ref = useRef<HTMLInputElement>(null);
  async function go(value = code) { if (busy) return; setBusy(true); setError(""); try { await auth("verify", { factor_id: factorId, code: value }); onDone(); } catch (e) { setError((e as Error).message); set(""); setBusy(false); ref.current?.focus(); } }
  return <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void go(); }}><Field label="Six-digit code" required error={error}>{(p) => <Input {...p} ref={ref} autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => { const v = e.target.value.replace(/\D/g, ""); set(v); if (v.length === 6) void go(v); }} className="h-11! font-mono text-[18px]! tracking-[0.35em]" />}</Field><Button kind="primary" type="submit" busy={busy} disabled={code.length !== 6} className="h-11 w-full">{submit}</Button></form>;
}
export function Enrol({ onDone }: { onDone: () => void }) {
  const [f, set] = useState<{ factor_id: string; secret: string; uri: string } | null>(null), [error, setError] = useState(""), [qr, setQr] = useState(""); const started = useRef(false);
  useEffect(() => { if (started.current) return; started.current = true; auth<{ factor_id: string; secret: string; uri: string }>("enrol").then(async (d) => { setQr(await QRCode.toDataURL(d.uri, { margin: 2, width: 384 })); set(d); }).catch((e: Error) => setError(e.message)); }, []);
  if (error) return <Notice tone="crit">{error}</Notice>;
  if (!f) return <Skeleton rows={6} />;
  return <div className="space-y-5"><img src={qr} alt="QR code for your authenticator app. The setup key below does the same thing." width={192} height={192} className="rounded-md" /><div><p className="text-label text-ink-2">Can’t scan? Enter this key instead.</p><div className="mt-1 flex items-center gap-2"><code className="data min-w-0 break-all">{f.secret.match(/.{1,4}/g)!.join(" ")}</code><CopyButton text={f.secret} /></div></div><CodeForm factorId={f.factor_id} onDone={onDone} submit="Turn on and continue" /></div>;
}
