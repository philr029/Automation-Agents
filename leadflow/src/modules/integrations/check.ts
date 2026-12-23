/**
 * Connectivity checks. Each proves that the stored configuration and credential work using the
 * cheapest read-only call the service offers; none of them writes data or spends model tokens.
 */
import type { Db } from "@/db/client";
import { env } from "@/lib/env";
import { ConnectorError, assertSafeUrl, httpJson, type FetchLike } from "@/lib/http";
import { audit } from "@/lib/store";
import { anthropicCheck } from "@/modules/agents/anthropic";
import { mcpListTools } from "./mcp";
import { getIntegration, markChecked, oauthToken, recordUsage, restHeaders, type Resolved } from "./store";

type Deps = { fetchImpl?: FetchLike; getToken?: (scope: string) => Promise<string> };
const appToken = async (scope: string, d: Deps) => (d.getToken ?? (await import("@/lib/tokens")).getAppToken)(scope);

const checks: Record<string, (db: Db, i: Resolved, d: Deps) => Promise<string>> = {
  async graph(_db, _i, d) { await appToken("https://graph.microsoft.com/.default", d); return "Microsoft Entra ID issued an application token for Microsoft Graph. Individual permissions are exercised by the sources that use them."; },
  async dataverse(_db, i, d) {
    const base = assertSafeUrl(i.config.environmentUrl ?? "");
    const token = await appToken(`${base.origin}/.default`, d);
    const { data } = await httpJson<{ UserId?: string; OrganizationId?: string }>(`${base.origin}/api/data/v9.2/WhoAmI`, { headers: { authorization: `Bearer ${token}`, accept: "application/json", "OData-MaxVersion": "4.0", "OData-Version": "4.0" }, fetchImpl: d.fetchImpl });
    if (!data?.UserId) throw new ConnectorError("protocol", "WhoAmI did not return a user id");
    return `Connected to ${base.host} as application user ${data.UserId}.`;
  },
  async oauth2(_db, i, d) { await oauthToken(i, d.fetchImpl); return "The token endpoint issued an access token."; },
  async rest(db, i, d) {
    const base = assertSafeUrl(i.config.baseUrl ?? ""), path = i.config.healthPath || "/";
    if (!path.startsWith("/")) throw new ConnectorError("config", "The connectivity-check path must start with /");
    const r = await httpJson(new URL(base.pathname.replace(/\/$/, "") + path, base.origin).toString(), { headers: await restHeaders(db, i, d.fetchImpl), fetchImpl: d.fetchImpl });
    return `GET ${path} answered ${r.status}.`;
  },
  async mcp(_db, i) { const tools = await mcpListTools(i); return `Connected. ${tools.length} tool(s) offered${tools.length ? `: ${tools.slice(0, 8).map((t) => t.name).join(", ")}${tools.length > 8 ? "…" : ""}` : ""}.`; },
  async webhook(_db, i) {
    assertSafeUrl(i.config.url ?? "");
    if (!i.secrets.signingSecret) throw new ConnectorError("config", "A signing secret is required");
    return "The destination URL is acceptable and a signing secret is stored. Nothing was sent: a delivery is only made by a workflow step.";
  },
  async teams_workflow(_db, i) {
    if (!i.secrets.url) throw new ConnectorError("config", "The workflow's HTTP POST URL is required");
    assertSafeUrl(i.secrets.url);
    return "A workflow URL is stored and is an acceptable https address. Nothing was posted: use “Send a test alert” on the Notifications page to confirm delivery in Teams.";
  },
  async anthropic(_db, i, d) { return anthropicCheck(i, d.fetchImpl); },
  async openai(_db, i, d) {
    if (!i.secrets.apiKey || !i.config.model) throw new ConnectorError("config", "An API key and a model id are required");
    await httpJson(`https://api.openai.com/v1/models/${encodeURIComponent(i.config.model)}`, { headers: { authorization: `Bearer ${i.secrets.apiKey}` }, fetchImpl: d.fetchImpl });
    return `The key is accepted and model ${i.config.model} is available to it.`;
  },
  async azure_openai(_db, i, d) {
    assertSafeUrl(i.config.endpoint ?? "");
    if (!i.config.model || !i.config.apiVersion) throw new ConnectorError("config", "A deployment name and an API version are required");
    if (!i.secrets.apiKey) await appToken("https://cognitiveservices.azure.com/.default", d);
    return i.secrets.apiKey ? "Configuration is complete. The key is first exercised by an agent run (a check call would spend tokens)." : "Microsoft Entra ID issued a token for Azure AI services. The deployment is first exercised by an agent run.";
  },
  async gemini(_db, i, d) {
    if (!i.secrets.apiKey || !i.config.model) throw new ConnectorError("config", "An API key and a model id are required");
    await httpJson(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(i.config.model)}`, { headers: { "x-goog-api-key": i.secrets.apiKey }, fetchImpl: d.fetchImpl });
    return `The key is accepted and model ${i.config.model} is available to it.`;
  },
  async mock_llm() { if (env.isProd) throw new ConnectorError("config", "The mock model is not available in production"); return "Mock model ready. No external call is made."; },
};

export async function checkIntegration(db: Db, keyOrId: string, actor: string, deps: Deps = {}) {
  const started = Date.now();
  let i: Resolved | undefined, ok = false, message: string;
  try {
    i = await getIntegration(db, keyOrId);
    const fn = checks[i.kind];
    if (!fn) throw new ConnectorError("config", `No connectivity check exists for ${i.kind}`);
    message = await fn(db, i, deps); ok = true;
  } catch (e) { message = e instanceof ConnectorError ? `${e.kind}: ${e.message}` : (e as Error).message; }
  const ms = Date.now() - started;
  if (i) {
    await markChecked(db, i.id, { ok, message, ms });
    await recordUsage(db, { kind: "api", provider: `check:${i.kind}`, integrationId: i.id, ok, ms });
    await audit(db, actor, "integration.checked", { type: "integration", id: i.id }, { ok, kind: i.kind, message: message.slice(0, 200) });
  }
  return { ok, message: message.slice(0, 400), ms };
}
