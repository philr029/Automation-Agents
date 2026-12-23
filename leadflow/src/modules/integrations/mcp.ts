/** MCP client (official SDK, Streamable HTTP transport). One short-lived connection per operation. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ConnectorError, assertSafeUrl } from "@/lib/http";
import type { Resolved } from "./store";

async function withClient<T>(i: Resolved, fn: (c: Client) => Promise<T>, allowInsecure = false): Promise<T> {
  if (i.kind !== "mcp") throw new ConnectorError("config", `“${i.name}” is not an MCP server`);
  const url = allowInsecure ? new URL(i.config.url ?? "") : assertSafeUrl(i.config.url ?? "");
  const client = new Client({ name: "pr-ai-dynamics-automation-suite", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(url, { requestInit: { headers: i.secrets.token ? { authorization: `Bearer ${i.secrets.token}` } : {} } });
  try {
    await client.connect(transport);
    return await fn(client);
  } catch (e) {
    if (e instanceof ConnectorError) throw e;
    throw new ConnectorError("unavailable", `MCP server ${url.host}: ${(e as Error).message.slice(0, 200)}`);
  } finally { await client.close().catch(() => undefined); }
}

export const mcpListTools = (i: Resolved, allowInsecure = false) => withClient(i, async (c) => (await c.listTools()).tools.map((t) => ({ name: t.name, description: t.description ?? "" })), allowInsecure);
export const mcpCallTool = (i: Resolved, name: string, args: Record<string, unknown>, allowInsecure = false) =>
  withClient(i, async (c) => { const r = await c.callTool({ name, arguments: args }); return { isError: !!r.isError, content: r.content }; }, allowInsecure);
