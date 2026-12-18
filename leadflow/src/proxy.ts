import { NextResponse, type NextRequest } from "next/server";
import { missingSettings } from "@/lib/setup";

/**
 * Optimistic gate only: anonymous browsers are sent to sign-in before any page renders.
 * The real checks (signature-verified session, role permissions) run on the server in every
 * page, server action and route handler via requireUser()/getUser().
 */
/** The eight plugin pages of the product website (wording only). Anything else under /welcome/plugins/ stays behind sign-in. */
const PLUGIN_PAGE = /^\/welcome\/plugins\/pr-ai-[a-z]+(-[a-z]+)*$/;
const PUBLIC = [/^\/login$/, /^\/api\/auth\//, /^\/api\/webhooks\//, /^\/api\/workflows\/hooks\//, /^\/brand\//, /^\/api\/internal\//, /^\/api\/health$/, /^\/install$/, /^\/welcome$/, /^\/welcome\/plugins$/, PLUGIN_PAGE, /^\/setup$/, /^\/manifest\.webmanifest$/, /^\/sw\.js$/, /^\/api\/connect\/v1\//];

const SETUP_OPEN = [/^\/welcome$/, /^\/welcome\/plugins$/, PLUGIN_PAGE, /^\/setup$/, /^\/brand\//, /^\/manifest\.webmanifest$/, /^\/sw\.js$/];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // Until the required production settings exist, nothing but the product page, brand files and the set-up page is served.
  if (missingSettings().length && !SETUP_OPEN.some((r) => r.test(pathname))) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "not configured" }, { status: 503 });
    return NextResponse.rewrite(new URL("/setup", req.url));
  }
  if (PUBLIC.some((r) => r.test(pathname)) || req.cookies.has("lf_session")) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
