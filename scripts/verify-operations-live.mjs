#!/usr/bin/env node
/**
 * One-off probe: what does a signed-in owner actually see on /operations?
 *
 *   node scripts/verify-operations-live.mjs [baseUrl]
 *
 * Mints a session for an existing owner/admin account with
 * auth.admin.generateLink (no email is sent, no password is involved),
 * exchanges the token through @supabase/ssr so the cookie jar is exactly
 * what the app expects, then fetches the live route and asserts on the
 * HTML. Never prints the token, the session, or the cookie values.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const base = process.argv[2] ?? "https://transaxis.com.ng";

/** Load .env.local into the environment without printing it. */
const env = { ...process.env };
(function loadLocal() {
  const p = path.join(repoRoot, ".env.local");
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    env[m[1]] ??= value;
  }
})();

const url = env.SUPABASE_URL;
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
const anonKey = env.SUPABASE_ANON_KEY;
if (!url || !serviceKey || !anonKey) {
  console.error("  missing SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

/** 1. Find a real account whose role may see the operations centre. */
const { data: profiles, error: profilesError } = await admin
  .from("profiles")
  .select("id, org_id, role")
  .not("org_id", "is", null)
  .in("role", ["owner", "admin", "warehouse"])
  .limit(50);

if (profilesError) {
  console.error("  profiles query failed:", profilesError.message);
  process.exit(1);
}
if (!profiles || profiles.length === 0) {
  console.error("  no owner/admin/warehouse profile found");
  process.exit(1);
}

const roleCounts = {};
for (const p of profiles) roleCounts[p.role] = (roleCounts[p.role] ?? 0) + 1;
console.log("  candidate profiles by role:", JSON.stringify(roleCounts));

const chosen = profiles.find((p) => p.role === "owner") ?? profiles[0];
const { data: userData } = await admin.auth.admin.getUserById(chosen.id);
const email = userData?.user?.email;
if (!email) {
  console.error("  chosen profile has no auth user");
  process.exit(1);
}
console.log(`  probing as role=${chosen.role} org=${chosen.org_id.slice(0, 8)}…`);

/** 2. Mint a one-time token (admin API sends no email). */
const { data: link, error: linkError } = await admin.auth.admin.generateLink({
  type: "magiclink",
  email,
});
if (linkError || !link?.properties?.hashed_token) {
  console.error("  generateLink failed:", linkError?.message ?? "no hashed_token");
  process.exit(1);
}

/** 3. Exchange it through @supabase/ssr so the cookie jar matches the app. */
const jar = [];
const ssr = createServerClient(url, anonKey, {
  cookies: {
    getAll: () => [],
    setAll: (cookies) => {
      jar.push(...cookies);
    },
  },
});
const { error: verifyError } = await ssr.auth.verifyOtp({
  type: "email",
  token_hash: link.properties.hashed_token,
});
if (verifyError) {
  console.error("  verifyOtp failed:", verifyError.message);
  process.exit(1);
}
if (jar.length === 0) {
  console.error("  the exchange set no cookies — cannot build a session");
  process.exit(1);
}
const cookieHeader = jar.map((c) => `${c.name}=${c.value}`).join("; ");
console.log(`  session minted (${jar.length} cookie chunk(s))`);

/** 4. Fetch the live route with the session. */
const res = await fetch(`${base}/operations`, {
  headers: { cookie: cookieHeader },
  redirect: "manual",
  signal: AbortSignal.timeout(30_000),
});
const html = await res.text();
console.log(`\n  GET ${base}/operations -> HTTP ${res.status}`);
console.log(`  location: ${res.headers.get("location") ?? "(none)"}`);
console.log(`  x-matched-path: ${res.headers.get("x-matched-path") ?? "(none)"}`);
console.log(`  bytes: ${html.length}`);

// Where does the 404 marker text sit? RSC payload boilerplate or visible markup?
let idx = html.indexOf("This page could not be found");
while (idx !== -1) {
  console.log(`\n  --- 404-marker occurrence at offset ${idx}/${html.length} ---`);
  console.log("  …" + html.slice(Math.max(0, idx - 260), idx + 100).replace(/\s+/g, " "));
  idx = html.indexOf("This page could not be found", idx + 1);
}

// Control: does the marker also ride along on a page that is NOT /operations?
const control = await fetch(`${base}/login`, { signal: AbortSignal.timeout(30_000) });
const controlHtml = await control.text();
console.log(`\n  control GET ${base}/login -> HTTP ${control.status}, marker present: ${controlHtml.includes("This page could not be found")}`);

const markers = [
  ["NEXT.JS 404 PAGE", "This page could not be found"],
  ["operations page title", "Operations intelligence"],
  ["agent console", "Ask the operations agent"],
  ["approved purchase-order section", "Approved purchase orders"],
  ["purchase-order migration notice", "Purchase-order tracking is not installed yet"],
  ["empty approved-order list", "No approved purchase orders are waiting for delivery."],
  ["forbidden message", "Not available to your account"],
  ["governance-missing note", "governance tables are not in the database yet"],
  ["server-not-configured note", "The server is not configured"],
  ["unhandled error page", "Application error"],
];
for (const [label, needle] of markers) {
  console.log(`  ${html.includes(needle) ? "HIT " : "    "} ${label}`);
}
const ordersOffset = html.indexOf("Approved purchase orders");
if (ordersOffset >= 0) {
  console.log("  purchase-order markup:", html.slice(ordersOffset, ordersOffset + 1_000).replace(/\s+/g, " "));
}

/** 5. The console fetches /api/agent — is that route deployed? */
const agentRes = await fetch(`${base}/api/agent`, {
  method: "POST",
  headers: { cookie: cookieHeader, "content-type": "application/json" },
  body: JSON.stringify({ request: "" }),
  signal: AbortSignal.timeout(30_000),
});
const agentBody = await agentRes.text();
console.log(`\n  POST ${base}/api/agent -> HTTP ${agentRes.status}`);
console.log(`  body head: ${agentBody.slice(0, 200).replace(/\s+/g, " ")}`);

process.exit(0);
