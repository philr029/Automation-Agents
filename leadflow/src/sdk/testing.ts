import { manifestProblems, manifestSchema, type ManifestInput } from "./index";

/**
 * Contract check for connector authors. Use in a test:
 *   expect(checkManifest(myManifest)).toEqual([]);
 * Beyond `manifestProblems` it applies the house rules reviewers would otherwise check by hand.
 */
export function checkManifest(input: ManifestInput): string[] {
  const out = manifestProblems(input);
  if (out.length) return out;
  const m = manifestSchema.parse(input);
  for (const a of m.actions) if (a.effect !== "read" && !/approv|review|queue|notif|alert|post|send/i.test(a.description)) out.push(`Action '${a.key}' changes or sends something: its description must say how it is approved or who receives it.`);
  for (const s of m.sources) if (!/^https:\/\/[a-z0-9.-]+\//i.test(s.url)) out.push(`Source '${s.title}' needs a full https address.`);
  if (m.verifiedLive && !m.sources.length) out.push("A connector verified live must still cite its documentation.");
  if (/\b(guarantee|always works|fully supported)\b/i.test(m.summary)) out.push("The summary makes a promise the manifest cannot check.");
  return out;
}

/** A fetch double for connector tests: answers from a table of `METHOD path-prefix` → response, and records calls. */
export function fakeFetch(routes: Record<string, { status?: number; json?: unknown; headers?: Record<string, string> } | ((url: URL, init?: RequestInit) => { status?: number; json?: unknown; headers?: Record<string, string> })>) {
  const calls: { method: string; url: string; headers: Record<string, string>; body?: string }[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input)), method = (init?.method ?? "GET").toUpperCase();
    calls.push({ method, url: url.toString(), headers: Object.fromEntries(new Headers(init?.headers).entries()), body: typeof init?.body === "string" ? init.body : undefined });
    const hit = Object.entries(routes).find(([k]) => { const [m, p] = k.split(" "); return m === method && decodeURIComponent(url.pathname + url.search).startsWith(p); });
    if (!hit) return new Response(JSON.stringify({ error: "no route in fakeFetch" }), { status: 404 });
    const r = typeof hit[1] === "function" ? hit[1](url, init) : hit[1];
    return new Response(r.json === undefined ? null : JSON.stringify(r.json), { status: r.status ?? 200, headers: { "content-type": "application/json", ...r.headers } });
  }) as typeof fetch;
  return { fetch: impl, calls };
}
