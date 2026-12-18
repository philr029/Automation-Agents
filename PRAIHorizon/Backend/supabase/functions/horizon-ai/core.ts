// Horizon AI backend: request handling, limits and the image-provider call.
// Runtime-neutral (Web Fetch API only) so it runs on Supabase Edge Functions (Deno)
// and under Node for tests. Never log prompts, images or tokens from this file.

export interface Env {
  OPENAI_API_KEY?: string;
  OPENAI_IMAGE_MODEL?: string;
  IMAGE_QUALITY?: string;
  /** Comma-separated bearer tokens. When set, callers must present one. */
  ACCESS_TOKENS?: string;
  /** Images per UTC day across all callers. This is the spending guard. */
  DAILY_IMAGE_LIMIT?: string;
  /** Images per caller per hour. */
  CLIENT_HOURLY_LIMIT?: string;
  MAX_VARIATIONS?: string;
}

/** Atomically adds `amount` to a counter unless that would exceed `limit`. */
export interface UsageStore {
  reserve(key: string, window: string, amount: number, limit: number): Promise<boolean>;
  release(key: string, window: string, amount: number): Promise<void>;
}

export interface Deps {
  store: UsageStore;
  fetch: typeof fetch;
  now: () => Date;
  /** Network address of the caller, if the platform provides one. */
  clientAddress: string | null;
  log: (event: string, detail?: Record<string, string | number>) => void;
}

export const LIMITS = {
  bodyBytes: 16 * 1024 * 1024,
  promptLength: 2000,
  negativePromptLength: 600,
  referenceBytes: 10 * 1024 * 1024,
  side: { min: 64, max: 8192 },
  providerTimeoutMs: 55_000,
};

const DEFAULTS = { daily: 40, hourly: 6, variations: 2, model: "gpt-image-1", quality: "medium" };

export class MemoryStore implements UsageStore {
  private totals = new Map<string, number>();
  async reserve(key: string, window: string, amount: number, limit: number): Promise<boolean> {
    const id = `${key}|${window}`;
    const next = (this.totals.get(id) ?? 0) + amount;
    if (next > limit) return false;
    this.totals.set(id, next);
    return true;
  }
  async release(key: string, window: string, amount: number): Promise<void> {
    const id = `${key}|${window}`;
    this.totals.set(id, Math.max(0, (this.totals.get(id) ?? 0) - amount));
  }
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}

const problem = (status: number, message: string, headers: Record<string, string> = {}) => json(status, { message }, headers);

function positiveInt(text: string | undefined, fallback: number): number {
  const value = Number.parseInt(text ?? "", 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export function decodeBase64(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 !== 0) return null;
  try {
    const binary = atob(text);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

/** Identifies the formats the image provider accepts, by content rather than by name. */
export function sniffImage(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
  const starts = (sig: number[], at = 0) => sig.every((b, i) => bytes[at + i] === b);
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (starts([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

/** The provider offers three canvas shapes; pick the one closest to what was asked for. */
export function providerSize(width: number, height: number): "1024x1024" | "1024x1536" | "1536x1024" {
  const ratio = width / height;
  if (ratio < 0.85) return "1024x1536";
  if (ratio > 1.18) return "1536x1024";
  return "1024x1024";
}

interface GenerateInput {
  prompt: string;
  width: number;
  height: number;
  variations: number;
  reference: { bytes: Uint8Array; type: string } | null;
}

function parseGenerate(body: unknown, maxVariations: number): GenerateInput | string {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return "The request body must be a JSON object.";
  const b = body as Record<string, unknown>;
  if (typeof b.prompt !== "string") return "A prompt is required.";
  const prompt = b.prompt.trim();
  if (prompt.length === 0) return "A prompt is required.";
  if (prompt.length > LIMITS.promptLength) return `The prompt is longer than ${LIMITS.promptLength} characters.`;
  const negative = typeof b.negativePrompt === "string" ? b.negativePrompt.trim() : "";
  if (negative.length > LIMITS.negativePromptLength) return "The list of things to avoid is too long.";
  for (const side of [b.width, b.height]) {
    if (!Number.isInteger(side) || (side as number) < LIMITS.side.min || (side as number) > LIMITS.side.max) {
      return "The requested size is not supported.";
    }
  }
  const variations = b.variations === undefined || b.variations === null ? 1 : b.variations;
  if (!Number.isInteger(variations) || (variations as number) < 1) return "The number of variations is not valid.";
  let reference: GenerateInput["reference"] = null;
  if (b.referenceImage !== undefined && b.referenceImage !== null) {
    if (typeof b.referenceImage !== "string") return "The reference image could not be read.";
    const bytes = decodeBase64(b.referenceImage);
    if (!bytes || bytes.length === 0) return "The reference image could not be read.";
    if (bytes.length > LIMITS.referenceBytes) return "The reference image is larger than 10 MB.";
    const type = sniffImage(bytes);
    if (!type) return "The reference image must be a PNG, JPEG or WebP file.";
    reference = { bytes, type };
  }
  return {
    prompt: negative ? `${prompt}\n\nAvoid: ${negative}` : prompt,
    width: b.width as number,
    height: b.height as number,
    variations: Math.min(variations as number, maxVariations),
    reference,
  };
}

async function callProvider(input: GenerateInput, env: Env, deps: Deps): Promise<Response> {
  const model = env.OPENAI_IMAGE_MODEL || DEFAULTS.model;
  const quality = env.IMAGE_QUALITY || DEFAULTS.quality;
  const size = providerSize(input.width, input.height);
  const auth = { Authorization: `Bearer ${env.OPENAI_API_KEY}` };
  const signal = AbortSignal.timeout(LIMITS.providerTimeoutMs);
  if (input.reference) {
    const form = new FormData();
    form.set("model", model);
    form.set("prompt", input.prompt);
    form.set("n", String(input.variations));
    form.set("size", size);
    form.set("quality", quality);
    const extension = input.reference.type.split("/")[1];
    form.set("image", new Blob([input.reference.bytes as BlobPart], { type: input.reference.type }), `reference.${extension}`);
    return deps.fetch("https://api.openai.com/v1/images/edits", { method: "POST", headers: auth, body: form, signal });
  }
  return deps.fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt: input.prompt, n: input.variations, size, quality, output_format: "jpeg" }),
    signal,
  });
}

async function generate(request: Request, env: Env, deps: Deps, caller: string): Promise<Response> {
  let body: unknown;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).length > LIMITS.bodyBytes) return problem(400, "The request is too large.");
    body = JSON.parse(text);
  } catch {
    return problem(400, "The request body is not valid JSON.");
  }
  const input = parseGenerate(body, positiveInt(env.MAX_VARIATIONS, DEFAULTS.variations));
  if (typeof input === "string") return problem(422, input);
  if (!env.OPENAI_API_KEY) return problem(503, "Image generation is not configured on this server.");

  const now = deps.now().toISOString();
  const hour = now.slice(0, 13), day = now.slice(0, 10);
  const callerKey = `caller:${caller}`;
  if (!(await deps.store.reserve(callerKey, hour, input.variations, positiveInt(env.CLIENT_HOURLY_LIMIT, DEFAULTS.hourly)))) {
    const seconds = 3600 - (deps.now().getUTCMinutes() * 60 + deps.now().getUTCSeconds());
    return problem(429, "You have reached the hourly limit.", { "Retry-After": String(seconds) });
  }
  if (!(await deps.store.reserve("all", day, input.variations, positiveInt(env.DAILY_IMAGE_LIMIT, DEFAULTS.daily)))) {
    await deps.store.release(callerKey, hour, input.variations);
    return problem(429, "The service has reached today's limit.", { "Retry-After": "3600" });
  }
  const refund = async () => {
    await deps.store.release(callerKey, hour, input.variations);
    await deps.store.release("all", day, input.variations);
  };

  let reply: Response;
  try {
    reply = await callProvider(input, env, deps);
  } catch (error) {
    await refund();
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    deps.log("provider_unreachable", { timedOut: timedOut ? 1 : 0 });
    return problem(timedOut ? 504 : 502, "The image provider did not respond.");
  }

  if (!reply.ok) {
    await refund();
    let code = "";
    try {
      const detail = (await reply.json()) as { error?: { code?: string; type?: string } };
      code = String(detail.error?.code ?? detail.error?.type ?? "");
    } catch { /* body was not JSON */ }
    deps.log("provider_error", { status: reply.status, code });
    if (reply.status === 400) {
      const blocked = /moderation|content_policy|safety/i.test(code);
      return problem(422, blocked ? "The image provider's safety system declined this prompt." : "The image provider could not use this request.");
    }
    if (reply.status === 429) {
      const wait = Number.parseInt(reply.headers.get("Retry-After") ?? "", 10);
      return problem(429, "The image provider is busy.", { "Retry-After": String(Number.isFinite(wait) && wait > 0 ? wait : 30) });
    }
    // 401/403 here mean this server's key is wrong, not that the app is unauthorised.
    return problem(reply.status === 401 || reply.status === 403 ? 503 : 502, "The image provider is unavailable.");
  }

  let images: { image: string; seed: null }[] = [];
  try {
    const data = (await reply.json()) as { data?: { b64_json?: unknown }[] };
    images = (data.data ?? [])
      .map((item) => item.b64_json)
      .filter((value): value is string => typeof value === "string" && value.length > 0)
      .map((image) => ({ image, seed: null }));
  } catch { /* handled below */ }
  if (images.length === 0) {
    await refund();
    deps.log("provider_empty");
    return problem(502, "The image provider returned no image.");
  }
  deps.log("generated", { count: images.length, reference: input.reference ? 1 : 0 });
  return json(200, { images });
}

export async function handle(request: Request, env: Env, deps: Deps): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  const route = path.endsWith("/v1/generate") ? "generate" : path.endsWith("/v1/upscale") ? "upscale" : null;
  if (!route) return problem(404, "Not found.");
  if (request.method !== "POST") return problem(405, "Use POST.", { Allow: "POST" });

  const header = request.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const allowed = (env.ACCESS_TOKENS ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  if (allowed.length > 0) {
    let match = false;
    for (const candidate of allowed) match = constantTimeEqual(candidate, token) || match;
    if (!match) return problem(401, "Access denied.");
  }
  // Callers are counted by a hash, so neither tokens nor addresses are stored.
  const caller = (await sha256Hex(allowed.length > 0 ? `token:${token}` : `address:${deps.clientAddress ?? "unknown"}`)).slice(0, 32);

  if (route === "upscale") return problem(422, "Upscaling is not available on this server.");
  return generate(request, env, deps, caller);
}
