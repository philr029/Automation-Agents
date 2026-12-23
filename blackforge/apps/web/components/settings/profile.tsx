"use client";
import { useEffect, useId, useMemo, useState } from "react";
import { useGet, useSend } from "@/lib/api";
import { cx } from "@/lib/format";
import { useMe } from "@/lib/me";
import { getTheme, motionOff, setMotionOff, setTheme, type Theme } from "@/lib/theme";
import { Button, Field, Input, Notice, Region, Toggle, useToast } from "../ui";

const valid = (tz: string) => { try { new Intl.DateTimeFormat("en-GB", { timeZone: tz }); return !!tz; } catch { return false; } };
const THEMES: { value: Theme; label: string; help: string }[] = [{ value: "dark", label: "Dark", help: "Best in low light" }, { value: "light", label: "Light", help: "Best in bright rooms" }, { value: "system", label: "System", help: "Follows this device" }];
export function Profile() { return <div className="max-w-3xl"><About /><Appearance /><Email /></div>; }

function About() {
  const me = useMe(), toast = useToast(), list = useId(), [name, setName] = useState(me.display_name ?? ""), [tz, setTz] = useState(me.timezone), [tried, setTried] = useState(false);
  const zones = useMemo(() => { try { return ["UTC", ...Intl.supportedValuesOf("timeZone")]; } catch { return ["UTC", "Europe/London"]; } }, []), dirty = name.trim() !== (me.display_name ?? "") || tz !== me.timezone, badName = !name.trim(), badZone = !valid(tz);
  const m = useSend("PATCH", "/me", { refresh: ["/me", "/members"], body: () => ({ display_name: name.trim(), timezone: tz }), onSuccess: () => toast("Profile saved") });
  return <Region title="About you" note={me.email}>
    <form noValidate onSubmit={(e) => { e.preventDefault(); setTried(true); if (!badName && !badZone) m.mutate(undefined); }} className="grid gap-5 sm:grid-cols-2">
      <Field label="Name" required error={tried && badName ? "Enter the name you want others to see." : undefined} help="Shown to members, in reports and in the audit log.">{(p) => <Input {...p} value={name} maxLength={120} autoComplete="name" onChange={(e) => setName(e.target.value)} />}</Field>
      <Field label="Time zone" required error={badZone ? "Choose a time zone from the list, for example Europe/London." : undefined} help="Used for your study days and as the starting point for new schedules. Times on screen follow this device.">{(p) => <><Input {...p} list={list} value={tz} autoComplete="off" onChange={(e) => setTz(e.target.value.trim())} /><datalist id={list}>{zones.map((z) => <option key={z} value={z} />)}</datalist></>}</Field>
      {m.error && <div className="sm:col-span-2"><Notice tone="crit">{m.error.message}</Notice></div>}
      <div><Button kind="primary" type="submit" busy={m.isPending} disabled={!dirty}>Save profile</Button></div>
    </form></Region>;
}
function Appearance() {
  const [theme, set] = useState<Theme | null>(null), [still, setStill] = useState(false);
  useEffect(() => { set(getTheme()); setStill(motionOff()); }, []);
  // "System" is applied once by the shared helper, so follow changes for as long as this page is open.
  useEffect(() => { if (theme !== "system") return; const q = matchMedia("(prefers-color-scheme: light)"), f = () => setTheme("system"); q.addEventListener("change", f); return () => q.removeEventListener("change", f); }, [theme]);
  return <Region title="Appearance" note="Saved in this browser only">
    <fieldset><legend className="mb-1.5 text-label font-medium">Theme</legend><div className="grid gap-2 sm:grid-cols-3">{THEMES.map((t) => <label key={t.value} className={cx("cursor-pointer rounded-md border px-3 py-2.5 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-cyan", theme === t.value ? "border-cyan bg-raised" : "border-line-strong hover:bg-hover")}><input type="radio" name="theme" className="sr-only" checked={theme === t.value} onChange={() => { set(t.value); setTheme(t.value); }} /><span className="block text-label font-medium">{t.label}</span><span className="block text-cap text-ink-3">{t.help}</span></label>)}</div></fieldset>
    <div className="mt-5"><Toggle label="Reduce motion" help="Turns off animation here, even if your device allows it." checked={still} onChange={(v) => { setStill(v); setMotionOff(v); }} /></div></Region>;
}
function Email() {
  const me = useMe(), toast = useToast(), checks = useGet<{ items: { key: string; status: string }[] }>("/integrations"), mail = checks.data?.items.find((i) => i.key === "email")?.status, email = me.preferences.email ?? {};
  const m = useSend<any, boolean>("PATCH", "/me", { refresh: ["/me"], body: (v) => ({ preferences: { email: { ...email, daily_summary: v } } }), onSuccess: (_, v) => toast(v ? "Daily summary email requested" : "Daily summary email turned off", v && mail !== "configured" ? "cyan" : "good") });
  return <Region title="Email" note={`Sent to ${me.email}`}>
    <Toggle label="Daily security summary" help="Counts only: alerts, incidents, tasks and overdue findings. Sent when the daily summary schedule runs." checked={m.isPending ? !!m.variables : !!email.daily_summary} disabled={m.isPending} onChange={(v) => m.mutate(v, { onError: (e) => toast(e.message, "crit") })} />
    {mail !== "configured" && checks.data && <Notice tone="warn" title={mail ? "Email is not set up on this server" : "Email has not been checked"}>{mail ? "Your choice is saved, but no message will be sent until an administrator adds mail settings to the API service." : "Run the checks in Automation, Health to see whether this server can send mail."} In-app notifications work either way.</Notice>}
    <p className="mt-3 text-cap text-ink-3">This is the only message BLACKFORGE emails. Everything else stays in notifications.</p></Region>;
}
