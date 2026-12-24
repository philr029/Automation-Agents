"use server";

import { getAgent } from "@/lib/ai/agents";
import { MAX_QUESTION } from "@/lib/ai/prompt";
import { runAgent, type AgentAnswer } from "@/lib/ai/run";
import { limit } from "@/lib/security/rate-limit";
import { requireContextOrThrow } from "@/lib/session";

export type AskResult = { ok: true; answer: AgentAnswer } | { ok: false; error: string };

export async function askAgent(agentKey: string, question: string): Promise<AskResult> {
  let ctx;
  try {
    ctx = await requireContextOrThrow();
  } catch {
    return { ok: false, error: "Your session has ended. Sign in again." };
  }
  if (typeof agentKey !== "string" || !getAgent(agentKey)) return { ok: false, error: "Unknown agent." };
  if (typeof question !== "string" || question.length > MAX_QUESTION) return { ok: false, error: `Keep questions under ${MAX_QUESTION} characters.` };
  const rate = limit("ai", ctx.store.userId);
  if (!rate.allowed) return { ok: false, error: `Too many requests. Try again in ${rate.retryAfterSeconds} seconds.` };
  try {
    return { ok: true, answer: await runAgent(ctx.store, agentKey, question) };
  } catch (e) {
    console.error("agent failed", e);
    return { ok: false, error: "The agent could not complete that request." };
  }
}
