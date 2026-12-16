import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: { default: "LeadFlow", template: "%s · LeadFlow" }, description: "Lead automation and reconciliation centre (internal)", robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en-GB"><body>{children}</body></html>);
}
