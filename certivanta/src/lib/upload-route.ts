import "server-only";
import { getSession, needsMfaSetup } from "./auth";
import type { DbCtx } from "./db";
import { RateLimited } from "./ratelimit";
import { UserError } from "./records";
/** Same checks as a page or server action: signed in, second step done, a current organisation, and a request from this site. */
export async function uploadRoute(req: Request, fn: (ctx: DbCtx) => Promise<object>) {
  const fail = (status: number, error: string) => Response.json({ error }, { status });
  if (req.headers.get("sec-fetch-site") !== "same-origin") return fail(403, "That request did not come from this site.");
  const s = await getSession(); if (!s?.org || (s.mfaEnabled && !s.mfaPassed) || needsMfaSetup(s)) return fail(401, "You have been signed out. Sign in and try again.");
  try { return Response.json(await fn({ userId: s.userId, orgId: s.org.id })); }
  catch (e) {
    if (e instanceof RateLimited) return fail(429, e.message);
    if (e instanceof UserError) return fail(400, e.message);
    if ((e as { code?: string }).code === "42501") return fail(403, "You do not have permission to do that.");
    console.error("upload failed", e); return fail(500, "The file could not be uploaded. Try again.");
  }
}
