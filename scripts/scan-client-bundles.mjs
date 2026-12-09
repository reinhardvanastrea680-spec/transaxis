#!/usr/bin/env node
/**
 * Checks that the Supabase anon key never reaches the browser.
 *
 *   node scripts/scan-client-bundles.mjs
 *
 * The key used to be a NEXT_PUBLIC_ variable, which Next.js inlines into
 * every client bundle at build time. The source-level check in
 * scripts/auth-hardening.test.ts says no source file may name it — but source
 * is not what ships. This scans the built output, because that is the claim
 * that has to hold.
 *
 * The key must be in NO bundle at all — not the client ones, and not the
 * server ones either. A server-only environment variable is read at runtime,
 * not inlined at build time, so the built server code holds no copy of it.
 * That is better than merely keeping it out of the browser: the value is not
 * sitting in the deployed artefacts for anyone to read.
 *
 * Requires a build first: npm run build && node scripts/scan-client-bundles.mjs
 * Exits non-zero if the key is found in any bundle.
 */

import fs from "node:fs";
import path from "node:path";

function loadEnv(file = ".env.local") {
  if (!fs.existsSync(file)) return {};
  const out = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    out[m[1]] = v;
  }
  return out;
}

const env = { ...loadEnv(), ...process.env };
const anonKey = env.SUPABASE_ANON_KEY ?? env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const supabaseUrl = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? "";

if (!anonKey || !supabaseUrl) {
  console.error(
    "\n  No Supabase credentials in .env.local — nothing to scan for.\n",
  );
  process.exit(1);
}

/** Every text file under a directory, as {path, text}. */
function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(full));
      continue;
    }
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name);
    if (![".js", ".mjs", ".css", ".map", ".html", ".json"].includes(ext)) continue;
    try {
      out.push({ path: full, text: fs.readFileSync(full, "utf8") });
    } catch {
      /* unreadable — not a bundle */
    }
  }
  return out;
}

const clientFiles = walk(".next/static");
const serverFiles = walk(".next/server");

if (clientFiles.length === 0) {
  console.error(
    "\n  No client bundles found. Run npm run build first.\n",
  );
  process.exit(1);
}

const find = (files, needle) =>
  files.filter((f) => needle && f.text.includes(needle)).map((f) => f.path);

const clientKeyHits = find(clientFiles, anonKey);
const clientUrlHits = find(clientFiles, supabaseUrl);
const serverKeyHits = find(serverFiles, anonKey);

// Any JWT in a client bundle would be a key of some kind. The one we know
// about is the anon key, already counted above; anything else is worth
// knowing about too.
const jwtShape = /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/g;
const otherJwts = [];
for (const f of clientFiles) {
  for (const m of f.text.match(jwtShape) ?? []) {
    if (m === anonKey) continue;
    otherJwts.push(f.path);
  }
}

console.log(`\n  client bundles scanned: ${clientFiles.length}`);
console.log(`  server files scanned:   ${serverFiles.length}\n`);

const failures = [];

if (clientKeyHits.length) {
  failures.push(
    `the anon key is in ${clientKeyHits.length} client bundle(s):\n      ${clientKeyHits.join("\n      ")}`,
  );
  console.log(`  FAIL  anon key found in the client bundle`);
} else {
  console.log(`  PASS  no anon key in any client bundle`);
}

if (clientUrlHits.length) {
  failures.push(
    `the Supabase URL is in ${clientUrlHits.length} client bundle(s) — the browser is still talking to Supabase`,
  );
  console.log(`  FAIL  Supabase URL found in the client bundle`);
} else {
  console.log(`  PASS  no Supabase URL in any client bundle`);
}

if (otherJwts.length) {
  failures.push(
    `${new Set(otherJwts).size} client bundle(s) contain a JWT that is not the anon key`,
  );
  console.log(`  FAIL  an unknown JWT is in the client bundle`);
} else {
  console.log(`  PASS  no other JWT in any client bundle`);
}

if (serverKeyHits.length) {
  // A server-only variable is read at runtime, so finding it in a bundle
  // means something inlined it — which is the exact mistake this scan exists
  // to catch.
  failures.push(
    `the anon key is in ${serverKeyHits.length} server bundle(s) — something is inlining it`,
  );
  console.log(`  FAIL  the anon key is in a server bundle`);
} else {
  console.log(
    `  PASS  the anon key is in no server bundle either — it is read at runtime`,
  );
}

if (failures.length) {
  console.log("\n  FAILED\n");
  for (const f of failures) console.log(`    - ${f}`);
  console.log("");
  process.exit(1);
}

console.log("\n  PASSED\n");

// --- The live site, for comparison ---------------------------------------
//
// The point of the whole change is what a visitor's browser receives. The
// live site still runs the old build, so it still ships the key; this shows
// the difference in one line rather than leaving it to be argued about.

const live = process.env.LIVE_URL;
if (live) {
  try {
    const page = await fetch(`${live}/login`, {
      headers: { "user-agent": "Mozilla/5.0" },
    });
    const html = await page.text();
    const chunks = [...new Set(html.match(/\/_next\/static\/[^"']+\.js/g) ?? [])];

    let leaked = 0;
    for (const chunk of chunks) {
      const text = await fetch(`${live}${chunk}`, {
        headers: { "user-agent": "Mozilla/5.0" },
      }).then((r) => r.text());
      if ((anonKey && text.includes(anonKey)) ||
          (supabaseUrl && text.includes(supabaseUrl))) {
        leaked += 1;
      }
    }

    console.log(`  live site (${live})`);
    console.log(
      leaked
        ? `    LEAKS  ${leaked} of ${chunks.length} browser chunks carry the key`
        : `    clean  none of ${chunks.length} browser chunks carry the key`,
    );
    console.log("");
  } catch (error) {
    console.log(`  live site: could not be checked — ${error}`);
    console.log("");
  }
}
