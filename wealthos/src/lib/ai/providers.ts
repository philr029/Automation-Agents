import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { env } from "../env";

/**
 * Provider-independent text generation. One function, three adapters.
 * All calls are made from the server; keys never reach the browser.
 *
 * Status: the Anthropic adapter uses the official SDK. The OpenAI and Gemini
 * adapters call the providers' public REST endpoints directly and have NOT
 * been exercised against the live services from this codebase's test suite.
 */

export type Provider = "anthropic" | "openai" | "gemini";

export interface GenerateRequest {
  provider: Provider;
  system: string;
  user: string;
}

export interface GenerateResult {
  text: string;
  provider: Provider;
  model: string;
}

/** A failure the UI can explain. `message` is safe to show to the user. */
export class AiError extends Error {
  constructor(
    message: string,
    readonly code: "not_configured" | "refused" | "rate_limited" | "auth" | "unavailable" | "empty",
  ) {
    super(message);
    this.name = "AiError";
  }
}

export const PROVIDER_LABELS: Record<Provider, string> = { anthropic: "Anthropic (Claude)", openai: "OpenAI", gemini: "Google Gemini" };

/** Which providers have a key (and, where required, a model) configured. */
export function configuredProviders(): Record<Provider, boolean> {
  return {
    anthropic: Boolean(env.anthropicKey()),
    openai: Boolean(env.openaiKey() && env.openaiModel()),
    gemini: Boolean(env.geminiKey() && env.geminiModel()),
  };
}

const MAX_OUTPUT_TOKENS = 8000;
const TIMEOUT_MS = 120_000;

async function anthropic(req: GenerateRequest): Promise<GenerateResult> {
  const apiKey = env.anthropicKey();
  if (!apiKey) throw new AiError("No Anthropic API key is configured.", "not_configured");
  const model = env.anthropicModel();
  const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: 2 });
  try {
    // Server-side fallbacks let the API route a declined request to another model.
    const res = await client.beta.messages.create({
      model,
      max_tokens: MAX_OUTPUT_TOKENS,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: req.system,
      messages: [{ role: "user", content: req.user }],
    });
    if (res.stop_reason === "refusal") throw new AiError("The AI provider declined to answer that request.", "refused");
    const text = res.content
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    if (!text) throw new AiError("The AI provider returned an empty answer.", "empty");
    return { text, provider: "anthropic", model: res.model };
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new AiError("The Anthropic API key was rejected.", "auth");
    if (e instanceof Anthropic.RateLimitError) throw new AiError("The AI provider is rate limiting requests. Try again shortly.", "rate_limited");
    if (e instanceof Anthropic.APIError) throw new AiError("The AI provider could not complete the request.", "unavailable");
    throw new AiError("The AI provider could not be reached.", "unavailable");
  }
}

async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  } catch {
    throw new AiError("The AI provider could not be reached.", "unavailable");
  }
  if (res.status === 401 || res.status === 403) throw new AiError("The API key was rejected.", "auth");
  if (res.status === 429) throw new AiError("The AI provider is rate limiting requests. Try again shortly.", "rate_limited");
  if (!res.ok) throw new AiError("The AI provider could not complete the request.", "unavailable");
  return res.json();
}

async function openai(req: GenerateRequest): Promise<GenerateResult> {
  const key = env.openaiKey();
  const model = env.openaiModel();
  if (!key || !model) throw new AiError("OpenAI needs both OPENAI_API_KEY and OPENAI_MODEL.", "not_configured");
  const json = (await postJson(
    "https://api.openai.com/v1/chat/completions",
    { authorization: `Bearer ${key}` },
    { model, messages: [{ role: "system", content: req.system }, { role: "user", content: req.user }] },
  )) as { choices?: { message?: { content?: string; refusal?: string | null } }[] };
  const msg = json.choices?.[0]?.message;
  if (msg?.refusal) throw new AiError("The AI provider declined to answer that request.", "refused");
  const text = (msg?.content ?? "").trim();
  if (!text) throw new AiError("The AI provider returned an empty answer.", "empty");
  return { text, provider: "openai", model };
}

async function gemini(req: GenerateRequest): Promise<GenerateResult> {
  const key = env.geminiKey();
  const model = env.geminiModel();
  if (!key || !model) throw new AiError("Gemini needs both GEMINI_API_KEY and GEMINI_MODEL.", "not_configured");
  const json = (await postJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { "x-goog-api-key": key },
    { systemInstruction: { parts: [{ text: req.system }] }, contents: [{ role: "user", parts: [{ text: req.user }] }] },
  )) as { candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[] };
  const c = json.candidates?.[0];
  if (c?.finishReason === "SAFETY") throw new AiError("The AI provider declined to answer that request.", "refused");
  const text = (c?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
  if (!text) throw new AiError("The AI provider returned an empty answer.", "empty");
  return { text, provider: "gemini", model };
}

export function generate(req: GenerateRequest): Promise<GenerateResult> {
  return req.provider === "anthropic" ? anthropic(req) : req.provider === "openai" ? openai(req) : gemini(req);
}
