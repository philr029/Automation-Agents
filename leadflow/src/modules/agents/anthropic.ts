/**
 * Claude through the official Anthropic SDK (Messages API, manual tool loop: the suite needs its own
 * permission check, validation and logging around every tool call).
 *
 * - Thinking is adaptive (always on for current Opus models); depth is set with output_config.effort.
 * - Server-side refusal fallbacks are enabled ("default" routing), so a policy decline is retried on
 *   the fallback model inside the same call. A final stop_reason of "refusal" means the chain declined.
 * - The assistant turn is replayed exactly as returned, including thinking blocks.
 */
import Anthropic from "@anthropic-ai/sdk";
import { ConnectorError, type FetchLike } from "@/lib/http";
import type { Resolved } from "@/modules/integrations/store";
import type { Provider } from "./providers";


const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

export function anthropicProvider(i: Resolved, fetchImpl?: FetchLike): Provider {
  if (!i.secrets.apiKey) throw new ConnectorError("config", "No API key is stored for this integration");
  const model = i.config.model || "claude-opus-5-5";
  const effort = (EFFORTS as readonly string[]).includes(i.config.effort ?? "") ? (i.config.effort as (typeof EFFORTS)[number]) : "medium";
  const client = new Anthropic({ apiKey: i.secrets.apiKey, maxRetries: 2, timeout: 120_000, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  return {
    name: "anthropic", model,
    async step(req) {
      const messages: Anthropic.Beta.BetaMessageParam[] = [];
      for (const t of req.turns) {
        if (t.role === "user") messages.push({ role: "user", content: t.text });
        else if (t.role === "assistant") messages.push({ role: "assistant", content: t.raw as Anthropic.Beta.BetaContentBlockParam[] });
        else messages.push({ role: "user", content: t.results.map((r): Anthropic.Beta.BetaToolResultBlockParam => ({ type: "tool_result", tool_use_id: r.id, content: r.output, is_error: r.isError })) });
      }
      let res: Anthropic.Beta.BetaMessage;
      try {
        res = await client.beta.messages.create({
          model, max_tokens: req.maxTokens ?? 16000, system: req.system, messages,
          thinking: { type: "adaptive" }, output_config: { effort },
          betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
          ...(req.tools.length ? { tools: req.tools.map((t): Anthropic.Beta.BetaTool => ({ name: t.name, description: t.description, input_schema: t.parameters as Anthropic.Beta.BetaTool.InputSchema })) } : {}),
        });
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new ConnectorError("auth", "Anthropic rejected the API key");
        if (e instanceof Anthropic.RateLimitError) throw new ConnectorError("throttled", "Anthropic is rate limiting requests");
        if (e instanceof Anthropic.BadRequestError) throw new ConnectorError("protocol", `Anthropic rejected the request: ${e.message.slice(0, 200)}`);
        if (e instanceof Anthropic.APIError) throw new ConnectorError("unavailable", `Anthropic API error${e.status ? ` (HTTP ${e.status})` : ""}`);
        throw e;
      }
      const calls = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use").map((b) => ({ id: b.id, name: b.name, input: b.input }));
      const text = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("");
      const stop = res.stop_reason === "refusal" ? "refusal" : res.stop_reason === "max_tokens" ? "max_tokens" : res.stop_reason === "tool_use" && calls.length ? "tools" : "end";
      return { text, calls, raw: res.content, model: res.model, usage: { input: res.usage.input_tokens + (res.usage.cache_read_input_tokens ?? 0) + (res.usage.cache_creation_input_tokens ?? 0), output: res.usage.output_tokens }, stop };
    },
  };
}

/** Connectivity check that spends no tokens: confirms the key works and the configured model exists. */
export async function anthropicCheck(i: Resolved, fetchImpl?: FetchLike): Promise<string> {
  if (!i.secrets.apiKey) throw new ConnectorError("config", "No API key is stored for this integration");
  const client = new Anthropic({ apiKey: i.secrets.apiKey, maxRetries: 1, timeout: 20_000, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  try { const m = await client.models.retrieve(i.config.model || "claude-opus-5-5"); return `Key accepted; model ${m.id} is available.`; }
  catch (e) {
    if (e instanceof Anthropic.AuthenticationError) throw new ConnectorError("auth", "Anthropic rejected the API key");
    if (e instanceof Anthropic.NotFoundError) throw new ConnectorError("config", "That model id is not available to this key");
    if (e instanceof Anthropic.APIError) throw new ConnectorError("unavailable", `Anthropic API error${e.status ? ` (HTTP ${e.status})` : ""}`);
    throw new ConnectorError("unavailable", `Could not reach the Anthropic API: ${(e as Error).message.slice(0, 120)}`);
  }
}
