import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { cookies } from "next/headers";
import { appUrl } from "@/lib/env";
import "./globals.css";
export const metadata: Metadata = { metadataBase: new URL(appUrl()), title: { default: "SentinelPatch: know what needs patching", template: "%s | SentinelPatch" }, description: "See every business device, find missing updates and known vulnerabilities, and track the fix. For Windows, macOS and Linux." };
export const dynamic = "force-dynamic";
export default async function Root({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get("theme")?.value === "light" ? "light" : "dark";
  return <html lang="en-GB" data-theme={theme} className={`${GeistSans.variable} ${GeistMono.variable}`}><body>{children}</body></html>;
}
