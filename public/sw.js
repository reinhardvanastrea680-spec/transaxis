// v6: the brand assets changed (white mark on an emerald tile), and this
// worker caches static assets cache-first — without a new cache name the old
// logo and icons would keep serving from a returning visitor's disk.
//
// From here on the brand assets are safe without a bump: every one of them
// is requested with ?v=<fingerprint>, so a new fingerprint is a new URL, and
// a new URL is a cache miss that goes to the network. This bump only clears
// the copies cached under the old, unversioned URLs.
const CACHE = "transaxis-v6";
// The manifest is requested with the fingerprint too, so caching the plain
// /manifest.json would only keep a copy nothing ever asks for.
const PRECACHE = ["/", "/login"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Network-first for navigations and API, cache-first for static assets
  if (req.mode === "navigate" || url.pathname.startsWith("/api")) {
    event.respondWith(
      fetch(req).catch(() => caches.match(req).then((r) => r || caches.match("/"))),
    );
    return;
  }
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE).then((c) => c.put(req, clone));
        }
        return res;
      }).catch(() => cached);
    }),
  );
});
