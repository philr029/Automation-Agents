# Connector SDK (version 1.0.0)

A connector is a manifest plus functions. The manifest is the contract: the Marketplace, the
permission checks and the documentation are generated from it, and a manifest that overstates what
the connector does is rejected. Code: `src/sdk/`. Example: `src/sdk/examples/echo.ts`.

## Manifest

```ts
import { registerConnector } from "@/sdk";

registerConnector({
  key: "echo",                      // lowercase, unique
  name: "Echo example", version: "1.0.0", vendor: "Example Ltd",
  category: "Generic",              // CRM, Website, Helpdesk, Email, Forms, Collaboration, Files, Analytics, Generic
  status: "available",              // available | limited | planned
  verifiedLive: false,              // true only after a recorded test against the real service
  auth: ["api_key"],
  config: [{ key: "baseUrl", label: "Address" }],   // non-secret settings
  secrets: [{ key: "apiKey", label: "API key" }],   // stored encrypted, never shown again
  triggers: [], 
  actions: [{ key: "list_messages", label: "List messages", effect: "read", description: "…" }],
  limitations: ["…"],
  sources: [{ title: "Vendor API reference", url: "https://…" }],
  requires: { connect: "1.0.0" },
});
```

## Rules the SDK enforces

| Rule | Why |
| --- | --- |
| An action's `effect` is `read`, `propose` or `notify`. There is no `write`. | Changes to another system are proposals a person approves. |
| A `planned` connector declares no triggers or actions. | The Marketplace must not advertise what is not built. |
| A `limited` connector states its limitations. | Restrictions are documented, not discovered. |
| A third-party connector names the official documentation it was built from. | No invented endpoints. |
| Anything that looks like a credential belongs in `secrets`, not `config`. | Config is displayed; secrets are not. |
| An authenticated connector declares at least one secret. | |
| `requires.connect` must not exceed the SDK version. | Compatibility. |
| Keys are unique. | |

`manifestProblems(input)` returns every problem; `registerConnector` throws them all at once.

## Writing the functions

- Use `httpJson` from `src/lib/http.ts`: it applies timeouts, blocks private networks and
  unsafe redirects, and turns failures into a `ConnectorError` with a kind (`auth`, `rate_limit`,
  `unavailable`, `config`, `bad_response`).
- **A failure must throw.** Returning an empty list for a failed call would be counted as "no
  records", which is the one thing the platform must never do.
- Send credentials in headers, never in the address.
- Take `fetchImpl` as a parameter so tests need no network.

## Testing

```ts
import { checkManifest, fakeFetch } from "@/sdk/testing";

expect(checkManifest(myManifest)).toEqual([]);
const f = fakeFetch({ "GET /messages": { json: { messages: [] } }, "GET /down": { status: 503 } });
await listMessages({ baseUrl: "https://echo.example.com", apiKey: "k", fetchImpl: f.fetch });
expect(f.calls[0].headers["x-api-key"]).toBe("k");
```

Add the connector to `src/sdk/catalog.ts` and it appears in the Marketplace. `tests/connect.test.ts`
checks every catalogue entry.

## Not in this version

Third-party packages cannot be installed at runtime: connectors are code reviewed and shipped with
the application. There is no payment or licensing mechanism, by design.
