import "@fontsource-variable/inter/index.css";
import "./globals.css";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { Offline } from "@/components/client";
import { appUrl, brand } from "@/lib/brand";
export const generateMetadata = (): Metadata => ({
  metadataBase: new URL(appUrl()), title: { default: `${brand.name}: Cyber Essentials, ISO and AI compliance for UK organisations`, template: `%s | ${brand.name}` }, description: brand.description, applicationName: brand.name,
  manifest: "/manifest.webmanifest", icons: { icon: [{ url: "/icons/icon.svg", type: "image/svg+xml" }, { url: "/icons/icon-192.png", sizes: "192x192" }], apple: "/icons/apple-180.png" }, openGraph: { siteName: brand.name, locale: "en_GB", type: "website" }, twitter: { card: "summary_large_image" }, formatDetection: { telephone: false },
});
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F8FAFC" }, { media: "(prefers-color-scheme: dark)", color: "#081426" }] };
export default async function Root({ children }: { children: React.ReactNode }) {
  const t = (await cookies()).get("theme")?.value;
  return <html lang="en-GB" data-theme={t === "light" || t === "dark" ? t : undefined} className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning><body><a className="skip" href="#main">Skip to main content</a><Offline />{children}</body></html>;
}
