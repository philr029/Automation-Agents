import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "BLACKFORGE", template: "%s · BLACKFORGE" }, description: "Intelligence. Investigation. Defence.", applicationName: "BLACKFORGE", manifest: "/manifest.webmanifest",
  robots: { index: false, follow: false }, icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/icons/icon-192.png", sizes: "192x192" }], apple: "/icons/apple-touch-icon.png" }, appleWebApp: { capable: true, title: "BLACKFORGE", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: [{ media: "(prefers-color-scheme: dark)", color: "#080A0F" }, { media: "(prefers-color-scheme: light)", color: "#F4F6F9" }] };

// Runs before paint so the saved theme never flashes.
const boot = `(function(){try{var d=document.documentElement,t=localStorage.getItem("bf-theme")||"dark";d.dataset.theme=t==="system"?(matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):t;if(localStorage.getItem("bf-motion")==="off")d.dataset.motion="off";if(localStorage.getItem("bf-nav")==="closed")d.dataset.nav="closed"}catch(e){}})()`;
export default async function Root({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return <html lang="en-GB" data-theme="dark" suppressHydrationWarning><head><script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: boot }} /></head><body>{children}</body></html>;
}
