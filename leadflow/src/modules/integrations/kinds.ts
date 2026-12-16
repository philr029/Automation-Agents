/** Integration kinds offered by the Integration Centre. Client-safe: field names only, never values. */
export type KindSpec = {
  label: string; group: "Microsoft" | "AI model provider" | "API" | "Mock";
  description: string; requires: string;
  config: { key: string; label: string; help?: string; placeholder?: string }[];
  secrets: { key: string; label: string }[];
  llm?: boolean;
};

export const INTEGRATION_KINDS: Record<string, KindSpec> = {
  graph: { label: "Microsoft Graph", group: "Microsoft", description: "Mail and directory access with the suite's Entra application identity (client credentials).", requires: "Entra app registration with admin-consented application permissions; ENTRA_* environment variables.", config: [], secrets: [] },
  dataverse: { label: "Dataverse Web API", group: "Microsoft", description: "Dynamics 365 data through the Dataverse Web API with the suite's application user.", requires: "A Dataverse application user with a least-privilege security role in the target (sandbox first) environment.", config: [{ key: "environmentUrl", label: "Environment URL", placeholder: "https://yourorg.crm11.dynamics.com" }], secrets: [] },
  oauth2: { label: "OAuth 2.0 (client credentials)", group: "API", description: "Obtains bearer tokens from any OAuth 2.0 token endpoint for use by REST integrations.", requires: "A client id and secret issued by the API's owner.", config: [{ key: "tokenUrl", label: "Token endpoint URL" }, { key: "clientId", label: "Client id" }, { key: "scope", label: "Scope (optional)" }], secrets: [{ key: "clientSecret", label: "Client secret" }] },
  rest: { label: "REST API", group: "API", description: "A custom REST API that workflows and agents may call, and that can be polled as a lead source.", requires: "The API's base URL and a credential with read access (write access only if workflows post to it).", config: [
    { key: "baseUrl", label: "Base URL", placeholder: "https://api.example.com" }, { key: "auth", label: "Authentication", help: "none | bearer | header | basic | oauth2" },
    { key: "headerName", label: "Header name (for header auth)", placeholder: "X-Api-Key" }, { key: "username", label: "Username (for basic auth)" },
    { key: "oauthIntegration", label: "OAuth 2.0 integration key (for oauth2 auth)" }, { key: "healthPath", label: "Path used for the connectivity check", placeholder: "/health" },
  ], secrets: [{ key: "token", label: "Token, API key or password" }] },
  mcp: { label: "MCP server", group: "API", description: "A Model Context Protocol server (Streamable HTTP). Its tools can be called from workflow steps.", requires: "The server URL and, if it requires one, a bearer token.", config: [{ key: "url", label: "Server URL", placeholder: "https://mcp.example.com/mcp" }], secrets: [{ key: "token", label: "Bearer token (optional)" }] },
  webhook: { label: "Outbound webhook", group: "API", description: "A signed POST to another system (same HMAC scheme the suite verifies on inbound webhooks).", requires: "The receiving URL and a shared signing secret.", config: [{ key: "url", label: "Destination URL" }], secrets: [{ key: "signingSecret", label: "Signing secret" }] },
  anthropic: { label: "Claude (Anthropic API)", group: "AI model provider", llm: true, description: "Claude models through the official Anthropic SDK, with native tool use.", requires: "An Anthropic API key approved by your organisation for this data.", config: [{ key: "model", label: "Model id", placeholder: "claude-opus-5-5" }, { key: "effort", label: "Effort (low | medium | high)", placeholder: "medium" }], secrets: [{ key: "apiKey", label: "API key" }] },
  openai: { label: "OpenAI API", group: "AI model provider", llm: true, description: "OpenAI chat completions with function calling.", requires: "An OpenAI API key and the model id your organisation has approved.", config: [{ key: "model", label: "Model id" }], secrets: [{ key: "apiKey", label: "API key" }] },
  azure_openai: { label: "Azure OpenAI", group: "AI model provider", llm: true, description: "A chat-completions deployment in your own Azure tenant.", requires: "An Azure OpenAI resource and deployment; key, or leave the key blank to use the suite's Entra identity.", config: [{ key: "endpoint", label: "Resource endpoint", placeholder: "https://name.openai.azure.com" }, { key: "model", label: "Deployment name" }, { key: "apiVersion", label: "API version" }], secrets: [{ key: "apiKey", label: "API key (optional)" }] },
  gemini: { label: "Gemini API", group: "AI model provider", llm: true, description: "Google Gemini generateContent with function calling.", requires: "A Gemini API key and the model id your organisation has approved.", config: [{ key: "model", label: "Model id" }], secrets: [{ key: "apiKey", label: "API key" }] },
  mock_llm: { label: "Mock model (sandbox)", group: "Mock", llm: true, description: "A scripted stand-in for a model. It calls each permitted read-only tool once and then answers with the agent's built-in logic. No data leaves the suite.", requires: "Nothing. Not available in production.", config: [], secrets: [] },
};
export const LLM_KINDS = Object.entries(INTEGRATION_KINDS).filter(([, k]) => k.llm).map(([k]) => k);
