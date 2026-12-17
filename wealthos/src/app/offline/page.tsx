import type { Metadata } from "next";
import { AuthFrame } from "@/components/shell/auth-frame";

export const metadata: Metadata = { title: "Offline" };

export default function OfflinePage() {
  return (
    <AuthFrame title="You are offline" description="Your figures are never stored on this device, so they cannot be shown without a connection. Reconnect and try again.">
      {/* A full page load on purpose: this page is served from the service-worker cache while offline. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="inline-flex h-10 w-full items-center justify-center rounded-full bg-accent text-sm font-medium text-accent-ink">
        Try again
      </a>
    </AuthFrame>
  );
}
