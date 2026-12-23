"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";

/** Chromium's install event; not in the DOM typings and not available in Safari or Firefox. */
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

/** Registers the storage-free service worker (public/sw.js). Renders nothing. */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => { /* installation still works without it */ });
  }, []);
  return null;
}

/**
 * One-tap install where the browser offers it (Chrome, Edge, Android). Elsewhere it says so and the
 * written steps on the page apply. Shows a confirmation instead when already running as an app.
 */
export function InstallButton() {
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [state, setState] = useState<"checking" | "browser" | "installed">("checking");
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setEvent(e as InstallEvent); };
    const onInstalled = () => { setEvent(null); setState("installed"); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const t = window.setTimeout(() => setState(standalone ? "installed" : "browser"), 0);
    return () => { window.clearTimeout(t); window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);
  if (state === "installed") return <p role="status" className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink">The app is installed on this device. Open it from your home screen, Start menu or Applications.</p>;
  if (event) return (
    <button type="button" className="btn btn-primary" onClick={async () => { await event.prompt(); const { outcome } = await event.userChoice; if (outcome === "accepted") setState("installed"); setEvent(null); }}>
      <Download className="size-4" aria-hidden /><span>Install the app</span>
    </button>
  );
  return <p className="text-sm text-ink-2">{state === "checking" ? "Checking this browser…" : "This browser does not offer a one-tap install here. Follow the steps for your device below."}</p>;
}
