import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { cookies, headers } from "next/headers";
import { brand } from "@/lib/brand";
import { StyleNonce } from "@/components/shell/style-nonce";
import { ServiceWorker } from "@/components/shell/service-worker";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: brand.full, template: `%s · ${brand.product}` },
  description: brand.description,
  applicationName: brand.full,
  manifest: "/manifest.webmanifest",
  robots: { index: false, follow: false },
  icons: {
    icon: [{ url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: { capable: true, title: brand.product, statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: brand.themeColor.light },
    { media: "(prefers-color-scheme: dark)", color: brand.themeColor.dark },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The theme is a cookie so the server can render the right colours first time, with no inline script.
  const theme = (await cookies()).get("wos-theme")?.value;
  const dataTheme = theme === "light" || theme === "dark" ? theme : undefined;
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en-GB" data-theme={dataTheme} className={`${inter.variable} h-full`}>
      <body className="min-h-full bg-page text-ink">
        <StyleNonce nonce={nonce} />
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
