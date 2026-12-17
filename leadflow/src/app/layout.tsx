import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { RegisterServiceWorker } from "@/components/app-install";
import { brand } from "@/lib/brand";
import "./globals.css";

export const metadata: Metadata = { title: { default: brand.full, template: `%s · ${brand.full}` }, description: brand.description, robots: { index: false, follow: false }, icons: { icon: brand.logo.mark, apple: "/brand/app/apple-touch-icon.png" }, applicationName: brand.appShortName, appleWebApp: { capable: true, title: brand.appShortName, statusBarStyle: "default" }, formatDetection: { telephone: false, email: false, address: false } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: [{ media: "(prefers-color-scheme: light)", color: brand.themeColor.light }, { media: "(prefers-color-scheme: dark)", color: brand.themeColor.dark }] };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The chosen theme is applied on the server; with no choice the device preference decides (CSS media query).
  const choice = (await cookies()).get(brand.themeCookie)?.value;
  const theme = choice === "light" || choice === "dark" ? choice : undefined;
  return (<html lang="en-GB" data-theme={theme}><body>{children}<RegisterServiceWorker /></body></html>);
}
