/**
 * Model providers behind one small interface. Each maps the neutral transcript to its own native
 * tool-calling format and replays the provider's raw assistant turn unchanged on the next request.
 *
 * Credentials come from the Integration Centre (decrypted on the server for the request only) and are
 * sent as headers. They are never placed in a prompt, a tool result, a log line or the audit trail.
 */
import { ConnectorError, assertSafeUrl, httpJson, type FetchLike } from "@/lib/http";
import type { Resolved } from "@/modules/integrations/store";

export type ToolSchema = { name: string; description: string; parameters: Record<string, unknown> };
export type ToolCall = { id: string; name: string; input: unknown };
export type Turn =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; calls: ToolCall[]; raw: unknown }
  | { role: "tool"; results: { id: string; name: string; output: string; isError: boolean }[] };
export type StepResult = { text: string; calls: ToolCall[]; raw: unknown; usage: { input: number; output: number }; stop: "end" | "tools" | "max_tokens" | "refusal"; model?: string };
export type StepRequest = { system: string; turns: Turn[]; tools: ToolSchema[]; maxTokens?: number };
export interface Provider { name: string; model: string; step(req: StepRequest): Promise<StepResult> }
export type MockHint = { args: Record<string, unknown>; final: Record<string, unknown> };

const parseArgs = (s: unknown): unknown => { if (typeof s !== "string") return s ?? {}; try { return JSON.parse(s || "{}"); } catch { return { __invalid_json: s.slice(0, 200) }; } };

/** OpenAI chat completions (also the Azure OpenAI deployment route). */
function openAi(i: Resolved, fetchImpl?: FetchLike, getToken?: (scope: string) => Promise<string>): Provider {
  const azure = i.kind === "azure_openai", model = i.config.model ?? "";
  if (!model) throw new ConnectorError("config", azure ? "Azure OpenAI needs a deployment name" : "OpenAI needs a model id (set the one your organisation has approved)");
  return {
    name: i.kind, model,
    async step(req) {
      let url = "https://api.openai.com/v1/chat/completions";
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (azure) {
        const base = assertSafeUrl(i.config.endpoint ?? "");
        if (!/\.openai\.azure\.com$|\.cognitiveservices\.azure\.com$/.test(base.hostname)) throw new ConnectorError("config", "The endpoint must be an Azure OpenAI resource");
        if (!i.config.apiVersion) throw new ConnectorError("config", "Azure OpenAI needs an API version");
        url = `${base.origin}/openai/deployments/${encodeURIComponent(model)}/chat/completions?api-version=${encodeURIComponent(i.config.apiVersion)}`;
        if (i.secrets.apiKey) headers["api-key"] = i.secrets.apiKey;
        else headers.authorization = `Bearer ${await (getToken ?? (await import("@/lib/tokens")).getAppToken)("https://cognitiveservices.azure.com/.default")}`;
      } else {
        if (!i.secrets.apiKey) throw new ConnectorError("config", "No API key is stored for this integration");
        headers.authorization = `Bearer ${i.secrets.apiKey}`;
      }
      const messages: unknown[] = [{ role: "system", content: req.system }];
      for (const t of req.turns) {
        if (t.role === "user") messages.push({ role: "user", content: t.text });
        else if (t.role === "assistant") messages.push(t.raw);
        else for (const r of t.results) messages.push({ role: "tool", tool_call_id: r.id, content: r.output });
      }
      const body = { ...(azure ? {} : { model }), messages, ...(req.tools.length ? { tools: req.tools.map((f) => ({ type: "function", function: f })) } : {}), [azure ? "max_tokens" : "max_completion_tokens"]: req.maxTokens ?? 2000 };
      type R = { model?: string; choices?: { finish_reason?: string; message?: { content?: string | null; refusal?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      const { data } = await httpJson<R>(url, { method: "POST", headers, body: JSON.stringify(body), fetchImpl, timeoutMs: 120_000 });
      const c = data?.choices?.[0], m = c?.message;
      if (!m) throw new ConnectorError("protocol", "The model returned no message");
      const calls = (m.tool_calls ?? []).map((tc) => ({ id: tc.id, name: tc.function.name, input: parseArgs(tc.function.arguments) }));
      return { text: m.content ?? "", calls, raw: m, model: data.model, usage: { input: data.usage?.prompt_tokens ?? 0, output: data.usage?.completion_tokens ?? 0 }, stop: m.refusal ? "refusal" : calls.length ? "tools" : c?.finish_reason === "length" ? "max_tokens" : "end" };
    },
  };
}

/** Gemini's function declarations accept an OpenAPI-style subset: drop keywords it does not list. */
const forGemini = (s: unknown): unknown => Array.isArray(s) ? s.map(forGemini) : s && typeof s === "object"
  ? Object.fromEntries(Object.entries(s).filter(([k]) => k !== "$schema" && k !== "additionalProperties").map(([k, v]) => [k, forGemini(v)])) : s;

function gemini(i: Resolved, fetchImpl?: FetchLike): Provider {
  const model = i.config.model ?? "";
  if (!model || !/^[A-Za-z0-9._-]+$/.test(model)) throw new ConnectorError("config", "Gemini needs a model id (set the one your organisation has approved)");
  return {
    name: "gemini", model,
    async step(req) {
      if (!i.secrets.apiKey) throw new ConnectorError("config", "No API key is stored for this integration");
      const contents: unknown[] = [];
      for (const t of req.turns) {
        if (t.role === "user") contents.push({ role: "user", parts: [{ text: t.text }] });
        else if (t.role === "assistant") contents.push(t.raw);
        else contents.push({ role: "user", parts: t.results.map((r) => ({ functionResponse: { name: r.name, response: { result: r.output } } })) });
      }
      const body = { systemInstruction: { parts: [{ text: req.system }] }, contents, ...(req.tools.length ? { tools: [{ functionDeclarations: req.tools.map((f) => ({ ...f, parameters: forGemini(f.parameters) })) }] } : {}), generationConfig: { maxOutputTokens: req.maxTokens ?? 2000 } };
      type Part = { text?: string; thought?: boolean; functionCall?: { name: string; args?: unknown } };
      type R = { modelVersion?: string; candidates?: { finishReason?: string; content?: { role?: string; parts?: Part[] } }[]; promptFeedback?: { blockReason?: string }; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } };
      const { data } = await httpJson<R>(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": i.secrets.apiKey }, body: JSON.stringify(body), fetchImpl, timeoutMs: 120_000 });
      const c = data?.candidates?.[0], parts = c?.content?.parts ?? [];
      const usage = { input: data?.usageMetadata?.promptTokenCount ?? 0, output: (data?.usageMetadata?.candidatesTokenCount ?? 0) + (data?.usageMetadata?.thoughtsTokenCount ?? 0) };
      if (!c || data?.promptFeedback?.blockReason || c.finishReason === "SAFETY") return { text: "", calls: [], raw: { role: "model", parts: [] }, usage, stop: "refusal" };
      const calls = parts.filter((p) => p.functionCall).map((p, n) => ({ id: `call_${req.turns.length}_${n}`, name: p.functionCall!.name, input: p.functionCall!.args ?? {} }));
      return { text: parts.filter((p) => p.text && !p.thought).map((p) => p.text).join(""), calls, raw: { role: "model", parts }, model: data.modelVersion, usage, stop: calls.length ? "tools" : c.finishReason === "MAX_TOKENS" ? "max_tokens" : "end" };
    },
  };
}

/**
 * Sandbox stand-in for a model: exercises the same loop, tool permissions and validation with no
 * network call. It requests each permitted read-only tool whose arguments it can fill, then answers
 * with the result the agent's built-in logic produced. Token counts are estimates.
 */
export function mockProvider(hint: MockHint): Provider {
  return {
    name: "mock_llm", model: "mock",
    async step(req) {
      const est = (s: string) => Math.ceil(s.length / 4);
      const input = est(req.system + JSON.stringify(req.turns));
      if (!req.turns.some((t) => t.role === "tool")) {
        const calls = req.tools.filter((t) => !/propose/.test(t.name)).flatMap((t, n) => {
          const required = ((t.parameters as { required?: string[] }).required ?? []);
          return required.every((k) => hint.args[k] !== undefined) ? [{ id: `mock_${n}`, name: t.name, input: Object.fromEntries(required.map((k) => [k, hint.args[k]])) }] : [];
        }).slice(0, 4);
        if (calls.length) return { text: "", calls, raw: { calls }, usage: { input, output: est(JSON.stringify(calls)) }, stop: "tools" };
      }
      const text = JSON.stringify(hint.final);
      return { text, calls: [], raw: { text }, usage: { input, output: est(text) }, stop: "end" };
    },
  };
}

export async function providerFor(i: Resolved, opts: { fetchImpl?: FetchLike; getToken?: (scope: string) => Promise<string>; mock?: MockHint } = {}): Promise<Provider> {
  switch (i.kind) {
    case "anthropic": return (await import("./anthropic")).anthropicProvider(i, opts.fetchImpl);
    case "openai": case "azure_openai": return openAi(i, opts.fetchImpl, opts.getToken);
    case "gemini": return gemini(i, opts.fetchImpl);
    case "mock_llm":
      if (process.env.LEADFLOW_ENV === "production") throw new ConnectorError("config", "The mock model cannot be used in production");
      return mockProvider(opts.mock ?? { args: {}, final: {} });
    default: throw new ConnectorError("config", `“${i.name}” is not a model provider`);
  }
}
