#!/usr/bin/env node
/**
 * Checks that a deployment has everything the hardened auth needs.
 *
 *   node scripts/check-deploy-readiness.mjs
 *
 * This exists because of one specific way the change can go wrong: the app
 * refuses every sign-in and sign-up in production when the captcha is not
 * configured. That is the correct behaviour — a missing captcha must fail
 * loudly rather than silently removing the protection — but it means a
 * deployment without the Cloudflare keys locks every user out.
 *
 * It also checks that the server-only Supabase variables are in place and
 * that the public ones are gone, because a stray NEXT_PUBLIC_SUPABASE_ANON_KEY
 * is exactly what puts the key back in the browser.
 *
 * Reads the environment; changes nothing.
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

const problems = [];
const notes = [];

/** A variable that must be present. */
function required(name, why) {
  const value = (env[name] ?? "").trim();
  if (!value) {
    problems.push(`${name} is not set — ${why}`);
    return null;
  }
  return value;
}

/** A variable that must be absent. */
function forbidden(name, why) {
  if ((env[name] ?? "").trim()) {
    problems.push(`${name} is set — ${why}`);
  }
}

// --- Supabase ------------------------------------------------------------

required("SUPABASE_URL", "the server cannot reach Supabase without it");
required("SUPABASE_ANON_KEY", "the server cannot authenticate without it");
required("SUPABASE_SERVICE_ROLE_KEY", "profile lookups and admin actions need it");

forbidden(
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "a NEXT_PUBLIC_ variable is inlined into every browser bundle. Delete it; " +
    "SUPABASE_ANON_KEY does the same job on the server.",
);

// --- Cloudflare Turnstile ------------------------------------------------

const siteKey = required(
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
  "without it the browser renders no captcha and every sign-in is refused in production",
);
const secretKey = required(
  "TURNSTILE_SECRET_KEY",
  "without it the server refuses every sign-in and sign-up in production",
);

// The site key is a NEXT_PUBLIC_ variable, so it is read at build time. A
// value that is set only after the build will not be in the deployed page.
if (siteKey) {
  const isTestKey = siteKey.startsWith("1x00000000000000000000AA");
  if (isTestKey) {
    notes.push(
      "NEXT_PUBLIC_TURNSTILE_SITE_KEY is Cloudflare's always-pass test key — " +
        "it is fine for local work, but it accepts every challenge, so use a " +
        "real widget in production.",
    );
  }
}
if (secretKey && secretKey.startsWith("1x0000000000000000000000000000000AA")) {
  notes.push(
    "TURNSTILE_SECRET_KEY is Cloudflare's always-pass test key — it accepts " +
      "every challenge, so use a real secret key in production.",
  );
}

// --- Report --------------------------------------------------------------

console.log("\n  deployment readiness\n");

if (problems.length) {
  console.log("  NOT READY\n");
  for (const p of problems) console.log(`    - ${p}`);
  console.log("");
} else {
  console.log("  READY — every variable the hardened auth needs is present\n");
}

if (notes.length) {
  console.log("  notes\n");
  for (const n of notes) console.log(`    - ${n}`);
  console.log("");
}

if (problems.length) {
  console.log("  See docs/AUTH_HARDENING.md for what each variable does.\n");
  process.exit(1);
}
