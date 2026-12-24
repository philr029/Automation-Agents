import type { Instrumentation } from "next";
/** Writes one structured line per server error and, when ERROR_WEBHOOK_URL is set, posts it to your monitoring service. No request bodies, cookies or query strings. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const e = error as Error & { digest?: string }, event = { level: "error", at: new Date().toISOString(), message: String(e.message).slice(0, 300), digest: e.digest, method: request.method, path: request.path.split("?")[0], route: context.routePath, kind: context.routeType };
  console.error(JSON.stringify(event));
  const url = process.env.ERROR_WEBHOOK_URL; if (!url?.startsWith("https://")) return;
  await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...event, text: `${event.method} ${event.path}: ${event.message}` }), signal: AbortSignal.timeout(3000) }).catch(() => null);
};
