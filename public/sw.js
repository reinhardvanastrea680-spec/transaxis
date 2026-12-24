// v7: the App Router's RSC payload requests were being served cache-first.
// They are GETs without mode "navigate", so they fell into the catch-all
// cache-first branch, and any 200 — including a no-store one — was kept
// forever. After a deploy the cached payload pointed at chunks the new build
// no longer ships, and a returning visitor's navigation rendered the 404
// page for a route that exists (reported on /operations). Fresh browsers
// never saw it, which is why every clean test passed.
//
// From v7:
//   - an RSC payload request (the `RSC` header, or the router's `_rsc` URL
//     key) always goes to the network and never reads or writes the cache —
//     a stale payload has no honest fallback;
//   - only hash-addressed build output (/_next/static/) is served
//     cache-first, because a new build is a new URL there;
//   - everything else is network-first with the cache as an offline
//     fallback, so a deploy is live for every visitor on their next load;
//   - the cache name is bumped, so activation deletes every entry v6 wrote,
//     including any stale payload already on a visitor's disk. skipWaiting
//     and clients.claim were already there, so one reload is enough.
const CACHE = "transaxis-v7";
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
  // The App Router's payload requests for client navigations and prefetches.
  // mode is not "navigate" for these, so they must be recognised by their
  // own markers before anything reaches for the cache.
  const isRsc = req.headers.get("rsc") === "1" || url.searchParams.has("_rsc");
  if (isRsc) {
    event.respondWith(fetch(req));
    return;
  }

  // Network-first for documents and API, so a deploy is live immediately
  // and the cached shell is only an offline fallback.
  if (req.mode === "navigate" || url.pathname.startsWith("/api")) {
    event.respondWith(
      fetch(req).catch(() => caches.match(req).then((r) => r || caches.match("/"))),
    );
    return;
  }

  // Hash-addressed build output is immutable: cache-first is correct here
  // and only here. A new build ships new hashes, so an old entry can never
  // be served for new code.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE).then((c) => c.put(req, clone));
          }
          return res;
        });
      }),
    );
    return;
  }

  // Everything else (versioned brand assets, fonts, the demo video): fresh
  // when online, cache as the offline fallback. Only 200s are kept — a
  // range request (206) or a redirect is passed through untouched.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const clone = res.clone();
          caches.open(CACHE).then((c) => c.put(req, clone));
        }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || Response.error())),
  );
});
