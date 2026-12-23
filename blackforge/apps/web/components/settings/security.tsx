"use client";
import { useQuery } from "@tanstack/react-query";
import { KeyRound, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ApiError, api, useGet, useRefresh } from "@/lib/api";
import { ago, plural, time } from "@/lib/format";
import { useMe } from "@/lib/me";
import { Enrol, auth } from "../authenticator";
import { Button, Confirm, Dialog, Field, Input, Load, Notice, Region, Status, useToast } from "../ui";

export function Security() { return <div className="max-w-3xl"><Password /><Factors /><Sessions /></div>; }
export async function signOut() { await fetch("/api/auth/logout", { method: "POST" }).catch(() => null); location.assign("/login"); }

function Password() {
  const me = useMe(), toast = useToast(), refresh = useRefresh(), [v, set] = useState({ current: "", next: "", again: "" }), [error, setError] = useState(""), [busy, setBusy] = useState(false), [tried, setTried] = useState(false), [done, setDone] = useState(false);
  const short = v.next.length < 12, long = new TextEncoder().encode(v.next).length > 72, differ = v.next !== v.again, field = (k: keyof typeof v) => ({ type: "password", value: v[k], onChange: (e: any) => { set({ ...v, [k]: e.target.value }); setDone(false); } });
  async function go() {
    setTried(true); setError(""); if (!v.current || short || long || differ) return; setBusy(true);
    try { await auth("password", { current: v.current, next: v.next }); set({ current: "", next: "", again: "" }); setTried(false); setDone(true); toast("Password changed"); void refresh("/me/sessions"); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <Region title="Password" note="Changing it signs out every other session.">
    <form noValidate onSubmit={(e) => { e.preventDefault(); void go(); }} className="grid gap-4 sm:grid-cols-2">
      <input type="text" name="username" autoComplete="username" value={me.email} readOnly hidden />
      <Field label="Current password" required className="sm:col-span-2 sm:max-w-[calc(50%-8px)]" error={tried && !v.current ? "Enter your current password." : undefined}>{(p) => <Input {...p} {...field("current")} autoComplete="current-password" />}</Field>
      <Field label="New password" required help="At least 12 characters. A short sentence works well." error={tried && short ? "Use at least 12 characters." : long ? "Use a shorter password. The limit is 72 bytes." : undefined}>{(p) => <Input {...p} {...field("next")} autoComplete="new-password" />}</Field>
      <Field label="New password again" required error={differ && (tried || v.again.length >= v.next.length) && v.again ? "These don’t match." : tried && !v.again && !short ? "Type the new password again." : undefined}>{(p) => <Input {...p} {...field("again")} autoComplete="new-password" />}</Field>
      <div className="sm:col-span-2" role="status">{error && <Notice tone="crit" title="Your password was not changed">{error}</Notice>}{done && <Notice tone="good" title="Your password has changed">Other sessions have been signed out.</Notice>}</div>
      <div><Button type="submit" icon={KeyRound} busy={busy}>Change password</Button></div>
    </form></Region>;
}
function Factors() {
  const q = useQuery<{ items: { id: string; name?: string }[] }, ApiError>({ queryKey: ["auth:factors"], queryFn: () => auth("factors"), staleTime: 0 }), toast = useToast(), refresh = useRefresh(), [add, setAdd] = useState(false), [drop, setDrop] = useState<{ id: string; name?: string } | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<Error | null>(null);
  async function remove() { if (!drop) return; setBusy(true); setError(null); try { await auth("remove-factor", { factor_id: drop.id }); setDrop(null); toast("Authenticator removed"); await q.refetch(); void refresh("/me"); } catch (e) { setError(e as Error); } finally { setBusy(false); } }
  return <Region title="Authenticators" note="A code from one of these is needed at every sign-in." actions={<Button small icon={Plus} onClick={() => setAdd(true)}>Add authenticator</Button>}>
    <Load q={q} rows={2}>{(d) => <><ul>{d.items.map((f) => <li key={f.id} className="flex min-h-12 items-center gap-4 border-b border-line py-2"><span className="min-w-0 flex-1 text-label font-medium [overflow-wrap:anywhere]">{f.name || "Authenticator"}</span><Button small kind="quiet" icon={Trash2} disabled={d.items.length < 2} aria-label={`Remove ${f.name || "authenticator"}`} onClick={() => { setError(null); setDrop(f); }}>Remove</Button></li>)}</ul>{d.items.length < 2 && <Notice tone="warn" title="You have one authenticator">There are no recovery codes. If you lose this device you will be locked out, so add a second one on another device. The last authenticator can’t be removed.</Notice>}</>}</Load>
    <Dialog open={add} onClose={() => setAdd(false)} title="Add authenticator" description="Scan the code with an authenticator app on another device. The setup key is shown only now.">{add && <Enrol onDone={() => { setAdd(false); toast("Authenticator added"); void q.refetch(); void refresh("/me"); }} />}</Dialog>
    <Confirm open={!!drop} onClose={() => setDrop(null)} title="Remove this authenticator?" action="Remove authenticator" busy={busy} error={error} onConfirm={() => void remove()}><p>Codes from {drop?.name || "this authenticator"} will stop working. Make sure you can still use another one.</p></Confirm>
  </Region>;
}
interface Session { id: string; created_at: string; last_used_at: string | null; user_agent: string | null; ip: string | null; current: boolean }
export function device(ua: string | null): string {
  // Once a session is renewed, the sign-in service records the web server ("node") instead of the browser.
  if (!ua || ua === "node") return "Browser not recorded";
  const app = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\/|CriOS/.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "", os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : "";
  return app || os ? [app || "Unknown browser", os].filter(Boolean).join(" on ") : ua.slice(0, 60);
}
function Sessions() {
  const q = useGet<{ items: Session[] }>("/me/sessions"), refresh = useRefresh(), toast = useToast(), [ask, setAsk] = useState<Session | "others" | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<Error | null>(null);
  async function go() {
    if (!ask) return; setBusy(true); setError(null);
    try {
      if (ask !== "others" && ask.current) { await signOut(); return; }
      const list = ask === "others" ? q.data!.items.filter((s) => !s.current) : [ask];
      for (const s of list) await api(`/me/sessions/${s.id}`, { method: "DELETE" }).catch((e) => { if ((e as ApiError).status !== 404) throw e; });
      toast(list.length === 1 ? "Session signed out" : `${plural(list.length, "session")} signed out`); setAsk(null);
    } catch (e) { setError(e as Error); } finally { setBusy(false); void refresh("/me/sessions"); }
  }
  return <Region title="Sessions" note="Signing out a session takes effect on its next request." actions={(q.data?.items.length ?? 0) > 1 && <Button small onClick={() => { setError(null); setAsk("others"); }}>Sign out all others</Button>}>
    <Load q={q} rows={3}>{(d) => <ul>{d.items.map((s) => <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-3"><div className="min-w-0 flex-1 basis-56"><p className="flex flex-wrap items-center gap-x-3 text-label font-medium">{device(s.user_agent)}{s.current && <Status tone="good">This session</Status>}</p><p className="text-cap text-ink-3">{s.ip && <><span className="data">{s.ip}</span> · </>}Signed in {time(s.created_at)} · last renewed {ago(s.last_used_at ?? s.created_at)}</p></div><Button small kind="quiet" aria-label={`Sign out ${device(s.user_agent)}, signed in ${time(s.created_at)}`} onClick={() => { setError(null); setAsk(s); }}>Sign out</Button></li>)}</ul>}</Load>
    <Confirm open={!!ask} onClose={() => setAsk(null)} title={ask === "others" ? "Sign out all other sessions?" : ask?.current ? "Sign out of this session?" : "Sign out this session?"} action={ask === "others" ? "Sign out all others" : "Sign out"} busy={busy} error={error} onConfirm={() => void go()}><p>{ask === "others" ? "Every browser except this one will need a password and code to get back in." : ask?.current ? "You will return to the sign-in page." : `${device(ask?.user_agent ?? null)} will need a password and code to get back in.`}</p></Confirm>
  </Region>;
}
