/*
 * WealthOS service worker. Deliberately minimal:
 *  - it NEVER caches pages or API responses, because they contain financial data;
 *  - it caches only the offline notice and brand icons, so the installed app
 *    shows a clear message instead of a browser error when there is no network.
 */
const CACHE = "wealthos-shell-v1";
const SHELL = ["/offline", "/icons/icon-192.png", "/brand/mark.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.mode !== "navigate") return;
  event.respondWith(fetch(req).catch(() => caches.match("/offline").then((r) => r ?? Response.error())));
});
