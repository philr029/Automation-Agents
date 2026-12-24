import "server-only";
import { unstable_rethrow } from "next/navigation";
import { RateLimited } from "./ratelimit";
export type FormState = { error?: string; ok?: string; data?: any } | null;
export class UserError extends Error {}
/** Turns expected failures into messages and hides everything else. Every server action goes through here. */
export async function run(fn: () => Promise<FormState>): Promise<FormState> {
  try { return await fn(); } catch (e) {
    unstable_rethrow(e);
    if (e instanceof UserError || e instanceof RateLimited) return { error: e.message };
    const p = e as { code?: string; message?: string };
    if (p.code === "42501") return { error: "You do not have permission to do that." };
    if (p.code === "23505") return { error: "That already exists." };
    if (p.code === "P0001") return { error: `${p.message}.` };
    if (["23514", "22P02", "23503", "22008"].includes(p.code ?? "")) return { error: "One of the values is not allowed. Check the form and try again." };
    console.error("action failed", p.code ?? (e as Error).name, (e as Error).message);
    return { error: "Something went wrong and nothing was saved. Try again." };
  }
}
export const str = (f: FormData, k: string, max = 300) => { const v = f.get(k); return typeof v === "string" ? v.trim().slice(0, max) : ""; };
