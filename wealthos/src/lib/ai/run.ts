import "server-only";
import type { Store } from "../data/store";
import { loadDataset } from "../insights";
import { getAgent } from "./agents";
import { buildFactPack, type Insight } from "./facts";
import { buildPrompt, parseLabelled, sanitiseQuestion } from "./prompt";
import { AiError, configuredProviders, generate, PROVIDER_LABELS } from "./providers";

export interface AgentAnswer {
  agent: string;
  /** "ai": written by the external provider from the fact pack. "local": deterministic, nothing left the server. */
  source: "ai" | "local";
  provider?: string;
  /** Why the local path was used, when it was. */
  reason?: string;
  insights: Insight[];
}

/**
 * Runs one agent. Financial data is sent to an external provider only when
 * the user has given consent in Settings AND the provider is configured.
 * In every other case the deterministic insights are returned instead.
 */
export async function runAgent(store: Store, agentKey: string, question: string, now: Date = new Date()): Promise<AgentAnswer> {
  const agent = getAgent(agentKey);
  if (!agent) throw new Error("Unknown agent");
  const data = await loadDataset(store);
  const { settings } = data;
  const pack = buildFactPack(agent, data, settings.ai_scopes, now);
  const local = (reason: string): AgentAnswer => ({ agent: agent.name, source: "local", reason, insights: pack.insights });
  const q = sanitiseQuestion(question || agent.starter);

  if (store.mode === "demo") return local("Demonstration mode never contacts an AI provider. These insights are calculated locally.");
  if (!settings.ai_consent) return local("You have not given consent to share data with an AI provider, so these insights are calculated locally. You can change this in Settings.");
  if (!configuredProviders()[settings.ai_provider]) return local(`${PROVIDER_LABELS[settings.ai_provider]} is not configured on the server, so these insights are calculated locally.`);

  try {
    const prompt = buildPrompt(agent, pack, q);
    const res = await generate({ provider: settings.ai_provider, ...prompt });
    const insights = parseLabelled(res.text);
    await store.insert("audit_log", { action: "ai_request", entity: agent.key, detail: `${res.provider}; scopes: ${pack.scopesUsed.join(",") || "none"}` }).catch(() => {});
    await store.insert("ai_messages", { agent: agent.key, role: "user", content: q }).catch(() => {});
    await store.insert("ai_messages", { agent: agent.key, role: "assistant", content: res.text.slice(0, 20_000), provider: res.provider }).catch(() => {});
    return { agent: agent.name, source: "ai", provider: `${PROVIDER_LABELS[res.provider]} · ${res.model}`, insights: insights.length ? insights : pack.insights };
  } catch (e) {
    const why = e instanceof AiError ? e.message : "The AI provider could not be reached.";
    return local(`${why} Showing locally calculated insights instead.`);
  }
}
