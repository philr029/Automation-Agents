import { NextResponse, type NextRequest } from "next/server";
/** Sets a fresh script nonce on every request. Access control lives next to the data, not here. */
export function proxy(req: NextRequest) {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64"), dev = process.env.NODE_ENV === "development";
  const csp = [`default-src 'self'`, `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data: blob:`, `font-src 'self'`, `connect-src 'self'`, `worker-src 'self'`, `manifest-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`, ...((process.env.APP_URL ?? "").startsWith("https") ? ["upgrade-insecure-requests"] : [])].join("; ");
  const headers = new Headers(req.headers); headers.set("x-nonce", nonce); headers.set("content-security-policy", csp); headers.set("x-path", req.nextUrl.pathname);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", csp);
  if (/^\/(app|admin|account|api|login|verify|invite|reset)(\/|$)/.test(req.nextUrl.pathname)) { res.headers.set("cache-control", "private, no-store"); res.headers.set("x-robots-tag", "noindex"); }
  return res;
}
export const config = { matcher: ["/((?!_next/static|_next/image|icons/|sw.js|manifest.webmanifest|favicon.ico).*)"] };
