/**
 * EXAMPLE CONNECTOR — a complete, minimal connector to copy. It is not registered in the catalogue.
 * It "connects" to a fictional HTTP echo service: one read action, one polling trigger.
 * See docs/CONNECT-SDK.md for the walkthrough and tests/connect.test.ts for its contract test.
 */
import { ConnectorError, httpJson, type FetchLike } from "@/lib/http";
import type { ManifestInput } from "@/sdk";

export const echoManifest: ManifestInput = {
  key: "example_echo", name: "Example Echo", version: "1.0.0", category: "Generic", vendor: "Example",
  summary: "Worked example for connector authors. Reads messages from a fictional echo API.",
  status: "available", auth: ["api_key"],
  config: [{ key: "baseUrl", label: "Base URL", required: true, placeholder: "https://echo.example.com" }],
  secrets: [{ key: "apiKey", label: "API key" }],
  triggers: [{ key: "new_message", label: "New message", kind: "poll", description: "Polls for messages newer than the last checkpoint." }],
  actions: [{ key: "list_messages", label: "List messages", effect: "read", description: "Returns messages after a cursor." }],
  limitations: ["Fictional service: for learning only."],
};

export type EchoMessage = { id: string; text: string; at: string };
/** Implementation style to follow: inject fetch, send the secret only in a header, throw ConnectorError — never return [] on failure. */
export async function listMessages(opts: { baseUrl: string; apiKey: string; after?: string; fetchImpl?: FetchLike }): Promise<{ messages: EchoMessage[]; cursor?: string }> {
  if (!opts.apiKey) throw new ConnectorError("config", "API key is not set");
  const url = new URL("/messages", opts.baseUrl);
  if (opts.after) url.searchParams.set("after", opts.after);
  const { data } = await httpJson<{ messages?: EchoMessage[] }>(url.toString(), { headers: { "X-Api-Key": opts.apiKey, Accept: "application/json" }, fetchImpl: opts.fetchImpl });
  if (!Array.isArray(data?.messages)) throw new ConnectorError("protocol", "Echo API returned an unexpected body");
  return { messages: data.messages, cursor: data.messages.at(-1)?.id ?? opts.after };
}
