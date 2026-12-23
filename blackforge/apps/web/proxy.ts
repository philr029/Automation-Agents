import { NextResponse, type NextRequest } from "next/server";

/** Per-request CSP nonce, and a redirect to sign-in when there is no session. The API still checks every request. */
export function proxy(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID()), dev = process.env.NODE_ENV !== "production";
  const upload = (() => { try { return new URL(process.env.BF_API_PUBLIC_URL ?? "http://127.0.0.1:8000").origin; } catch { return ""; } })();
  const csp = [
    "default-src 'self'", `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // Charts and motion set inline style attributes. Styles cannot run code.
    "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:", "font-src 'self'", `connect-src 'self' ${upload}${dev ? " ws:" : ""}`,
    "worker-src 'self' blob:", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'", "manifest-src 'self'",
  ].join("; ");
  const path = req.nextUrl.pathname;
  const open = path === "/login" || path === "/invite" || path === "/offline";
  const signedIn = ["bf_rt", "__Host-bf_rt"].some((n) => req.cookies.has(n));
  if (!open && !signedIn) {
    const url = new URL("/login", req.url);
    if (path !== "/") url.searchParams.set("next", path + req.nextUrl.search);
    return NextResponse.redirect(url);
  }
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce); headers.set("x-bf-path", path + req.nextUrl.search); headers.set("content-security-policy", csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", csp); res.headers.set("cache-control", "private, no-store");
  return res;
}
export const config = { matcher: ["/((?!api/|_next/static|_next/image|icons/|sw.js|manifest.webmanifest|favicon.ico|icon.svg|robots.txt).*)"] };
