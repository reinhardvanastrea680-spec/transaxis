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
 * It also checks the opposite: the key must be present in the server bundles,
 * because the server is the side that needs it. A build where it is in
 * neither would mean the app cannot authenticate at all.
 *
 * Requires a build first: npm run build && node scripts/scan-client-bundles.mjs
 * Exits non-zero if the key is found in a client bundle.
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

if (!serverKeyHits.length) {
  failures.push(
    "the anon key is in no server bundle either — the app could not authenticate",
  );
  console.log(`  FAIL  no anon key in the server bundle (the app is broken)`);
} else {
  console.log(
    `  PASS  the anon key is in the server bundle (${serverKeyHits.length} files), where it belongs`,
  );
}

if (failures.length) {
  console.log("\n  FAILED\n");
  for (const f of failures) console.log(`    - ${f}`);
  console.log("");
  process.exit(1);
}

console.log("\n  PASSED\n");
