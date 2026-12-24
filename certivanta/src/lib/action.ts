import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { FormState } from "@/components/client";
import { RateLimited } from "./ratelimit";
import { UserError } from "./records";
/** Turns expected failures into messages and hides everything else. Every server action goes through here. */
export async function run(fn: () => Promise<FormState>): Promise<FormState> {
  try { return await fn(); } catch (e) {
    unstable_rethrow(e);
    if (e instanceof UserError || e instanceof RateLimited) return { error: e.message };
    const p = e as { code?: string; message?: string };
    if (p.code === "42501") return { error: "You do not have permission to do that." };
    if (p.code === "23505") return { error: "That already exists." };
    if (p.code === "23503") return { error: "Something this depends on was not found. Refresh the page and try again." };
    if (p.code === "P0001") return { error: `${p.message}.` };
    if (p.code === "23514" || p.code === "22P02") return { error: "One of the values is not allowed. Check the form and try again." };
    console.error("action failed", e);
    return { error: "Something went wrong and nothing was saved. Try again, or contact support if it keeps happening." };
  }
}
export const str = (f: FormData, k: string, max = 300) => { const v = f.get(k); return typeof v === "string" ? v.trim().slice(0, max) : ""; };
