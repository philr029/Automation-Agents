import { loadTool, ToolInputError, type Values } from "@blackforge/toolkit";
// Tools read what they are given and nothing else, so the worker has no way out to the network.
const blocked = () => { throw new Error("Tools cannot use the network"); };
for (const k of ["XMLHttpRequest", "WebSocket", "EventSource", "WebTransport"]) if (k in self) Object.defineProperty(self, k, { value: blocked });
// The bundler loads tool code with importScripts, so that stays open for this app's own files only.
const load = (self as unknown as { importScripts: (...u: string[]) => void }).importScripts.bind(self);
Object.defineProperty(self, "importScripts", { value: (...urls: string[]) => { for (const u of urls) { const x = new URL(u, self.location.origin); if (x.origin !== self.location.origin || !x.pathname.startsWith("/_next/static/")) blocked(); } load(...urls); } });
self.onmessage = async (e: MessageEvent<{ slug: string; values: Values }>) => {
  try {
    const run = await loadTool(e.data.slug);
    // Code chunks and dictionaries load through import(), which does not use this.
    Object.defineProperty(self, "fetch", { value: blocked, configurable: true });
    self.postMessage({ ok: true, result: await run(e.data.values) });
  } catch (x) {
    const user = x instanceof ToolInputError;
    self.postMessage({ ok: false, message: user ? x.message : "This tool could not process that input. Check that it is the kind of data the tool expects.", field: user ? x.field : undefined });
  }
};
