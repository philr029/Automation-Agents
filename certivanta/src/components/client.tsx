"use client";
import { Menu, Monitor, Moon, Sun, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { sendLargeFiles, UploadError } from "./upload";

export type FormState = { ok?: string; error?: string; errors?: Record<string, string | undefined>; data?: unknown; reset?: boolean } | null | void;
export type FormAction = (form: FormData) => Promise<FormState>;
const Errors = createContext<Record<string, string | undefined>>({});
/** Submits to a server action, keeps what was typed, and moves focus to the problem when there is one. */
export function ActionForm({ action, children, submit = "Save", kind = "primary", confirm: ask, className, inline, onDone, hideOk, compact }: { action: FormAction; children?: ReactNode; submit?: ReactNode; kind?: "primary" | "secondary" | "quiet" | "danger"; confirm?: string; className?: string; inline?: boolean; onDone?: (s: Exclude<FormState, null | void>) => void; hideOk?: boolean; compact?: boolean }) {
  const [state, set] = useState<FormState>(null), [sending, progress] = useState<number | null>(null), [busy, start] = useTransition(), box = useRef<HTMLDivElement>(null), ref = useRef<HTMLFormElement>(null), router = useRouter();
  const send = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (busy || (ask && !window.confirm(ask))) return;
    const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    start(async () => { let r: FormState; try { await sendLargeFiles(fd, progress); progress(null); r = await action(fd); } catch (err) { progress(null); if (String((err as { digest?: string })?.digest).startsWith("NEXT_")) throw err; r = { error: err instanceof UploadError ? err.message : navigator.onLine ? "Something went wrong and nothing was saved. Try again." : "You are offline. Nothing was saved. Try again when you are connected." }; } start(() => { set(r); if (r && !r.error && !r.errors) { if (r.reset) ref.current?.reset(); router.refresh(); onDone?.(r); } }); });
  };
  const errs = Object.entries((state && state.errors) || {}).filter(([, v]) => v), bad = !!state && (!!state.error || errs.length > 0);
  useEffect(() => { if (bad) box.current?.focus(); }, [state, bad]);
  return <Errors.Provider value={(state && state.errors) || {}}><form ref={ref} method="post" onSubmit={send} noValidate className={className ?? (inline ? "inline-flex flex-wrap items-center gap-2" : "grid gap-5")}>
    {bad && <div ref={box} tabIndex={-1} role="alert" className="col-span-full w-full rounded-panel border-2 border-danger bg-danger-soft p-4 text-[0.95rem]"><p className="font-display font-semibold">{state!.error ?? "Please check these before saving"}</p>{errs.length > 0 && <ul className="mt-1 list-disc pl-5">{errs.map(([k, v]) => <li key={k}><a className="link" href={`#f-${k}`} onClick={(e) => { e.preventDefault(); document.getElementById(`f-${k}`)?.focus(); }}>{v}</a></li>)}</ul>}</div>}
    {children}
    <div className={inline || compact ? "" : "col-span-full flex flex-wrap items-center gap-3"}><button className={`btn btn-${kind}`} disabled={busy} aria-disabled={busy}>{busy ? (sending === null ? "Working" : `Uploading ${sending}%`) : submit}</button></div>
    <p role="status" className={state && state.ok && !hideOk ? "col-span-full rounded-panel bg-success-soft px-4 py-3 text-ink" : "sr-only"}>{state && state.ok && !hideOk ? state.ok : ""}</p>
  </form></Errors.Provider>;
}
export type FieldProps = { name: string; label: ReactNode; help?: ReactNode; required?: boolean; children: (p: { id: string; name: string; "aria-invalid"?: boolean; "aria-describedby"?: string; required?: boolean; className: string }) => ReactNode; optional?: boolean };
function Shell({ name, label, help, required, optional, children }: FieldProps) {
  const err = useContext(Errors)[name], id = `f-${name}`, uid = useId(), d = [help && `${uid}h`, err && `${uid}e`].filter(Boolean).join(" ") || undefined;
  return <div className="grid content-start gap-1.5"><label htmlFor={id} className="font-display text-[0.94rem] font-medium">{label}{!required && optional && <span className="font-normal text-muted"> (optional)</span>}</label>{help && <p id={`${uid}h`} className="small">{help}</p>}{children({ id, name, "aria-invalid": err ? true : undefined, "aria-describedby": d, required, className: "control" })}{err && <p id={`${uid}e`} className="text-[0.88rem] font-medium text-ink-danger">{err}</p>}</div>;
}
type Common = { name: string; label: ReactNode; help?: ReactNode; required?: boolean; optional?: boolean };
export const Input = ({ name, label, help, required, optional, ...r }: Common & Omit<React.ComponentProps<"input">, "name">) => <Shell {...{ name, label, help, required, optional }}>{(p) => <input {...r} {...p} />}</Shell>;
export const Area = ({ name, label, help, required, optional, rows = 4, ...r }: Common & Omit<React.ComponentProps<"textarea">, "name">) => <Shell {...{ name, label, help, required, optional }}>{(p) => <textarea rows={rows} {...r} {...p} />}</Shell>;
export const Select = ({ name, label, help, required, optional, options, blank, ...r }: Common & { options: { value: string; label: string }[]; blank?: string } & Omit<React.ComponentProps<"select">, "name">) => <Shell {...{ name, label, help, required, optional }}>{(p) => <select {...r} {...p}>{blank !== undefined && <option value="">{blank}</option>}{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}</Shell>;
export function Tick({ name, label, help, ...r }: Omit<Common, "required"> & Omit<React.ComponentProps<"input">, "name" | "type">) { const err = useContext(Errors)[name], uid = useId(); return <div><label className="flex min-h-6 items-start gap-3"><input type="checkbox" id={`f-${name}`} name={name} className="mt-1" aria-invalid={err ? true : undefined} aria-describedby={[help && uid, err && uid + "e"].filter(Boolean).join(" ") || undefined} {...r} /><span className="text-[0.95rem]">{label}</span></label>{help && <p id={uid} className="small ml-8">{help}</p>}{err && <p id={uid + "e"} className="ml-8 text-[0.88rem] font-medium text-ink-danger">{err}</p>}</div>; }

export function ThemeToggle({ initial }: { initial: string }) {
  const [t, set] = useState(initial), next = t === "system" ? "light" : t === "light" ? "dark" : "system", I = t === "dark" ? Moon : t === "light" ? Sun : Monitor;
  return <button type="button" className="btn btn-quiet !px-3" aria-label={`Colour theme: ${t}. Switch to ${next}`} title={`Theme: ${t}`} onClick={() => { set(next); document.cookie = `theme=${next};path=/;max-age=31536000;samesite=lax`; const r = document.documentElement; if (next === "system") delete r.dataset.theme; else r.dataset.theme = next; }}><I size={18} aria-hidden /></button>;
}
/** A modal menu on the native dialog element, which handles focus and Escape. */
export function Drawer({ label, children, trigger, className = "lg:hidden" }: { label: string; children: ReactNode; trigger?: ReactNode; className?: string }) {
  const d = useRef<HTMLDialogElement>(null), path = usePathname();
  useEffect(() => { d.current?.close(); }, [path]);
  return <div className={className}><button type="button" className="btn btn-quiet !px-3" aria-haspopup="dialog" onClick={() => d.current?.showModal()}>{trigger ?? <><Menu size={22} aria-hidden /><span>Menu</span></>}</button>
    <dialog ref={d} aria-label={label} className="m-0 ml-auto h-dvh max-h-none w-[min(23rem,92vw)] max-w-none bg-surface p-5 text-ink" onClick={(e) => { if (e.target === d.current || (e.target as HTMLElement).closest("a")) d.current?.close(); }}><div className="mb-2 flex justify-end"><button type="button" className="btn btn-quiet !px-3" onClick={() => d.current?.close()}><X size={22} aria-hidden /><span>Close</span></button></div>{children}</dialog></div>;
}
export const isCurrent = (path: string, href: string) => path === href || (href !== "/" && href !== "/app" && href !== "/admin" && path.startsWith(href + "/"));
export function useCurrent(href: string) { return isCurrent(usePathname(), href) ? ("page" as const) : undefined; }
/** Counts page views without cookies or identifiers. Honours Do Not Track and Global Privacy Control. */
export function PageView() {
  const path = usePathname();
  useEffect(() => { const n = navigator as Navigator & { globalPrivacyControl?: boolean }; if (n.doNotTrack === "1" || n.globalPrivacyControl) return; const source = new URLSearchParams(location.search).get("utm_source") ?? ""; navigator.sendBeacon("/api/view", new Blob([JSON.stringify({ path, source, ref: document.referrer })], { type: "application/json" })); }, [path]);
  return null;
}
export function Offline() {
  const [off, set] = useState(false);
  useEffect(() => { const f = () => set(!navigator.onLine); f(); addEventListener("online", f); addEventListener("offline", f); if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") navigator.serviceWorker.register("/sw.js").catch(() => {}); return () => { removeEventListener("online", f); removeEventListener("offline", f); }; }, []);
  return <div role="status">{off && <p className="bg-warn-soft px-4 py-2 text-center text-[0.92rem] text-ink">You are offline. Changes cannot be saved until you reconnect.</p>}</div>;
}
