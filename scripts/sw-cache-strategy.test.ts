import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * The service worker must never serve an App Router RSC payload from cache.
 *
 * The Operations route went live with its navbar link in the same deploy,
 * and a returning visitor whose worker had cached the route's RSC payload
 * got a payload pointing at chunks the new build no longer ships — the
 * router rendered "This page could not be found" for a route that exists.
 * Fresh browsers never saw it, which is why every clean check passed while
 * the person who reported it kept seeing a 404.
 *
 * The checks are on the source, because the invariant is the fetch
 * handler's BRANCH ORDER: an RSC request must be recognised before any
 * cache read or write can reach it.
 */

const sw = readFileSync("public/sw.js", "utf8");

let passed = 0;
const failures: string[] = [];

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    failures.push(`${name}: ${(error as Error).message}`);
  }
}

const fetchHandler = sw.slice(sw.indexOf('addEventListener("fetch"'));

test("the cache name is bumped, so activation deletes what the old worker wrote", () => {
  // A returning visitor's stale entries — the ones that broke navigation —
  // are only cleared if the new worker owns a different cache name.
  assert.match(sw, /const CACHE = "transaxis-v7"/);
  assert.doesNotMatch(sw, /transaxis-v6/);
});

test("the old worker's caches are deleted and the new one takes over at once", () => {
  // Without skipWaiting the worker waits for every tab to close, and
  // without clients.claim the poison survives the reload that installed
  // the fix. The visitor gets one reload, not a cache-clearing ritual.
  assert.match(sw, /self\.skipWaiting\(\)/);
  assert.match(sw, /self\.clients\.claim\(\)/);
  assert.match(sw, /keys\.filter\(\(k\) => k !== CACHE\)\.map\(\(k\) => caches\.delete\(k\)\)/);
});

test("RSC payload requests are recognised by their own markers", () => {
  // They are GETs without mode "navigate", so the navigation branch cannot
  // catch them. The App Router marks them with the RSC header and the _rsc
  // URL key.
  assert.match(sw, /req\.headers\.get\("rsc"\)\s*===\s*"1"/);
  assert.match(sw, /url\.searchParams\.has\("_rsc"\)/);
});

test("the RSC branch comes before any cache read or write", () => {
  // Order is the invariant. A caches.match or caches.open reachable by an
  // RSC request is exactly the bug that produced the 404.
  assert.ok(fetchHandler.length > 0, "the worker has no fetch handler");
  const rsc = fetchHandler.search(/headers\.get\("rsc"\)/);
  assert.ok(rsc !== -1, "the fetch handler does not test for RSC requests");
  const firstRead = fetchHandler.indexOf("caches.match");
  const firstWrite = fetchHandler.indexOf("caches.open");
  assert.ok(firstRead === -1 || rsc < firstRead, "an RSC request can reach a cache read");
  assert.ok(firstWrite === -1 || rsc < firstWrite, "an RSC request can reach a cache write");
});

test("RSC requests go to the network with no cache fallback", () => {
  // A stale payload has no honest fallback: serving it is what broke the
  // route. The RSC branch must be a bare fetch.
  const branch = fetchHandler.slice(
    fetchHandler.search(/headers\.get\("rsc"\)/),
    fetchHandler.search(/req\.mode === "navigate"/),
  );
  assert.match(branch, /event\.respondWith\(\s*fetch\(req\)\s*\)/);
  assert.doesNotMatch(branch, /caches\./);
});

test("only hash-addressed build output is served cache-first", () => {
  // /_next/static URLs carry a content hash, so a new build is a new URL
  // and an old entry can never be served for new code. Anywhere else, the
  // cache may only answer AFTER the network failed (an offline fallback in
  // a .catch), never before the network is tried.
  const staticGate = fetchHandler.indexOf('/_next/static/');
  assert.ok(staticGate !== -1, "the static branch is missing");
  const fallbackStart = fetchHandler.indexOf("// Everything else");
  const staticBranch = fetchHandler.slice(staticGate, fallbackStart);
  assert.match(
    staticBranch,
    /caches\.match\(req\)\.then\(\(cached\) => \{\s*if \(cached\) return cached;/,
    "the static branch no longer answers from the cache first",
  );
  const outside = fetchHandler.slice(0, staticGate) + fetchHandler.slice(fallbackStart);
  for (const m of outside.matchAll(/caches\.match\(req\)/g)) {
    const before = outside.slice(Math.max(0, (m.index ?? 0) - 40), m.index ?? 0);
    assert.match(
      before,
      /\.catch\(\(\) =>\s*$/,
      "a cache read is reachable before the network outside /_next/static/",
    );
  }
});

test("navigations and the API are network-first", () => {
  // A deploy has to be live for every visitor on their next load; the
  // cache is only for when the network is unreachable.
  assert.match(
    fetchHandler,
    /req\.mode === "navigate" \|\| url\.pathname\.startsWith\("\/api"\)/,
  );
  const navBranch = fetchHandler.slice(
    fetchHandler.search(/req\.mode === "navigate"/),
    fetchHandler.indexOf("/_next/static/"),
  );
  const fetchPos = navBranch.indexOf("fetch(req)");
  const cachePos = navBranch.indexOf("caches.match");
  assert.ok(fetchPos !== -1, "the navigation branch never fetches");
  assert.ok(cachePos === -1 || fetchPos < cachePos, "the navigation branch reads the cache first");
});

if (failures.length) {
  console.error(`\nFAIL ${failures.length} service worker cache strategy test(s)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`PASS ${passed} service worker cache strategy tests`);
