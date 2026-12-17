import Link from "next/link";
import { AuthFrame } from "@/components/shell/auth-frame";

export default function NotFound() {
  return (
    <AuthFrame title="Page not found" description="That address does not match any part of the app.">
      <Link href="/" className="inline-flex h-10 w-full items-center justify-center rounded-full bg-accent text-sm font-medium text-accent-ink">
        Go to Overview
      </Link>
    </AuthFrame>
  );
}
