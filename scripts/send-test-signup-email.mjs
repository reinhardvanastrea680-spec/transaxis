#!/usr/bin/env node
/**
 * Sends a real signup email so the delivered message can be read.
 *
 *   node scripts/send-test-signup-email.mjs [address]
 *
 * A template that carries `{{ .Token }}` in the source is not proof that the
 * code appears in the email that arrives — only the delivered message proves
 * that. This sends one to a real inbox.
 */

import fs from "node:fs";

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
const url = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
const service = env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !service) {
  console.error("\n  No Supabase credentials in .env.local.\n");
  process.exit(1);
}

// The company inbox by default: somewhere the user can actually look.
const address =
  process.argv[2] ?? env.CONTACT_EMAIL ?? "transaxis6.ng@gmail.com";

async function send(email, createUser) {
  const res = await fetch(`${url}/auth/v1/otp`, {
    method: "POST",
    headers: {
      apikey: service,
      authorization: `Bearer ${service}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ email, create_user: createUser }),
  });
  const body = await res.text();
  return { status: res.status, ok: res.ok, body: body.slice(0, 200) };
}

console.log("\n  sending test signup emails\n");

// An address that already exists: Supabase sends the MAGIC LINK template.
const existing = await send(address, false);
console.log(`  existing address (magic-link template): ${existing.status}`);
if (!existing.ok) console.log(`    ${existing.body}`);

// A brand-new address: Supabase sends the CONFIRMATION template, which is
// the one that was still a default until today.
const fresh = `code-check-${Date.now()}@example.org`;
const signup = await send(fresh, true);
console.log(`  new address (confirmation template):     ${signup.status}`);
if (!signup.ok) console.log(`    ${signup.body}`);

console.log(`\n  Check the inbox for ${address}.`);
console.log("  The email should show the code as a large number.");
console.log("  The new-address email may be rejected by the mail provider");
console.log("  (example.org is reserved) — the confirmation template is the");
console.log("  same one either way.\n");
