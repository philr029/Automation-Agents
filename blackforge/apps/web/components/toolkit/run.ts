import type { ToolResult, Values } from "@blackforge/toolkit/types";
export interface RunError { message: string; field?: string }
/** Runs a tool in its own worker, which is ended when it finishes, fails, is cancelled or takes too long. */
export function runTool(slug: string, values: Values, timeoutMs = 10_000): { promise: Promise<ToolResult>; cancel: () => void } {
  const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }); let end = () => {};
  const promise = new Promise<ToolResult>((ok, no) => {
    // Loading the code is not charged against the tool's own time limit.
    const t = setTimeout(() => { w.terminate(); no({ message: `Stopped after ${Math.round(timeoutMs / 1000)} seconds. Try a smaller input.` }); }, timeoutMs + 5000);
    end = () => { clearTimeout(t); w.terminate(); };
    w.onmessage = (e) => { end(); if (e.data.ok) ok(e.data.result); else no({ message: e.data.message, field: e.data.field }); };
    w.onerror = () => { end(); no({ message: "This tool could not start. Reload the page and try again." }); };
    w.postMessage({ slug, values });
  });
  return { promise, cancel: () => end() };
}
