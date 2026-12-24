/*
 * Service worker for the installed app.
 *
 * SECURITY: this worker stores nothing. It never opens the Cache API, IndexedDB or any other
 * storage, so no enquiry, customer detail or page is kept on the device. Its only job is to show
 * a plain "you are offline" page when a page load fails because there is no connection.
 * Do not add caching here (leadflow/CLAUDE.md rule 29).
 */
const OFFLINE_HTML = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Helvetica,Arial,sans-serif;background:#f5f5f7;color:#1d1d1f;padding:24px}main{max-width:26rem;text-align:center}h1{font-size:1.25rem;margin:0 0 .5rem}p{margin:0 0 1rem;line-height:1.5;color:#515154}a{display:inline-block;padding:.6rem 1.1rem;border-radius:.6rem;background:#1d1d1f;color:#fff;text-decoration:none;font-weight:600}@media(prefers-color-scheme:dark){body{background:#000;color:#f5f5f7}p{color:#a1a1a6}a{background:#f5f5f7;color:#000}}</style></head><body><main><h1>You are offline</h1><p>This application shows live data and keeps nothing on this device, so it needs a connection. Nothing has been lost.</p><a href="">Try again</a></main></body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  // Only full page loads are touched; every other request goes to the network untouched.
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    fetch(event.request).catch(
      () => new Response(OFFLINE_HTML, {
        status: 503,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
          "X-Content-Type-Options": "nosniff",
        },
      }),
    ),
  );
});
