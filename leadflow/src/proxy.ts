import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic gate only: anonymous browsers are sent to sign-in before any page renders.
 * The real checks (signature-verified session, role permissions) run on the server in every
 * page, server action and route handler via requireUser()/getUser().
 */
const PUBLIC = [/^\/login$/, /^\/api\/auth\//, /^\/api\/webhooks\//, /^\/api\/workflows\/hooks\//, /^\/brand\//, /^\/api\/internal\//, /^\/api\/health$/, /^\/install$/, /^\/welcome$/, /^\/manifest\.webmanifest$/, /^\/sw\.js$/, /^\/api\/connect\/v1\//];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname)) || req.cookies.has("lf_session")) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
