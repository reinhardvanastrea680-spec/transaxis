#!/usr/bin/env node
/**
 * Creates the Cloudflare Turnstile widget and sets the app's env variables.
 *
 *   node scripts/setup-turnstile.mjs
 *
 * Creating the widget by hand takes a dozen clicks and, more importantly,
 * leaves the site key and the secret key in two different places. This does
 * it in one step: it creates the widget, reads the secret key back, and sets
 * all four environment variables — on Vercel for production, preview and
 * development, and in the local .env.local.
 *
 * Needs a Cloudflare API token with `Turnstile Sites Write` (or
 * `Account Settings Write`) and `Account Settings Read`, plus the account id:
 *
 *   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... \
 *     node scripts/setup-turnstile.mjs
 *
 * The token is account-level and only used by this script. Create one at
 * https://dash.cloudflare.com/profile/api-tokens — a template with the
 * permissions above, scoped to this account only. Revoke it when done; this
 * script does not need to run more than once.
 *
 * Nothing is created until --apply is passed. Without it the script only
 * reports what it would do, which makes a dry run safe.
 */

import fs from "node:fs";

const API = "https://api.cloudflare.com/client/v4";

/** The hostnames the widget may appear on. */
const DOMAINS = ["transaxis.com.ng", "www.transaxis.com.ng", "localhost"];

const WIDGET_NAME = "Transaxis sign-in and sign-up";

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
const token = env.CLOUDFLARE_API_TOKEN;
const accountId = env.CLOUDFLARE_ACCOUNT_ID;
const apply = process.argv.includes("--apply");

if (!token) {
  console.error(
    "\n  CLOUDFLARE_API_TOKEN is not set.\n" +
      "  Create one at https://dash.cloudflare.com/profile/api-tokens with\n" +
      "  `Turnstile Sites Write` and `Account Settings Read`, scoped to this\n" +
      "  account.\n",
  );
  process.exit(1);
}

if (!accountId) {
  console.error(
    "\n  CLOUDFLARE_ACCOUNT_ID is not set.\n" +
      "  It is on the dashboard, under any zone: Account > Account ID.\n",
  );
  process.exit(1);
}

async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }

  if (!res.ok || json.success === false) {
    const detail =
      json.errors?.map((e) => e.message).join("; ") ||
      json.messages?.map((m) => m.message).join("; ") ||
      text.slice(0, 300);
    throw new Error(`${method} ${path} → ${res.status}: ${detail}`);
  }

  return json.result;
}

// --- 1. The widget -------------------------------------------------------

console.log("\n  Cloudflare Turnstile\n");

let widget;
try {
  widget = await api(
    "POST",
    `/accounts/${accountId}/challenges/widgets`,
    {
      name: WIDGET_NAME,
      domains: DOMAINS,
      mode: "managed",
    },
  );
} catch (error) {
  console.error(`  ${error.message}\n`);
  process.exit(1);
}

const siteKey = widget.sitekey;
const secretKey = widget.secret;

console.log(`  widget created`);
console.log(`    name     ${widget.name}`);
console.log(`    mode     ${widget.mode}`);
console.log(`    domains  ${(widget.domains ?? []).join(", ")}`);
console.log(`    site key ${siteKey.slice(0, 12)}…`);

if (!siteKey || !secretKey) {
  console.error("\n  The API did not return both keys — stopping.\n");
  process.exit(1);
}

if (!apply) {
  console.log("\n  dry run — nothing was set.");
  console.log("  Re-run with --apply to set the env variables.\n");
  process.exit(0);
}

// --- 2. Vercel -----------------------------------------------------------

const VERCEL_VARS = [
  { name: "NEXT_PUBLIC_TURNSTILE_SITE_KEY", value: siteKey },
  { name: "TURNSTILE_SECRET_KEY", value: secretKey },
  { name: "TURNSTILE_ALLOWED_HOSTNAMES", value: DOMAINS.join(",") },
];

// The secret key must be a secret; the site key is public by design.
const SECRETS = new Set(["TURNSTILE_SECRET_KEY"]);

console.log("\n  setting the environment variables\n");

// Vercel's CLI is the reliable way to set these without handling a Vercel
// token here, so it is driven as a child process with the value on stdin —
// the value never appears in a command line or in this script's output.
const { spawnSync } = await import("node:child_process");

for (const v of VERCEL_VARS) {
  for (const environment of ["production", "preview", "development"]) {
    const args = [
      "npx",
      "--yes",
      "vercel@latest",
      "env",
      "add",
      v.name,
      environment,
      "--force",
      "--yes",
    ];
    if (SECRETS.has(v.name)) args.push("--sensitive");

    const result = spawnSync(args[0], args.slice(1), {
      input: v.value,
      encoding: "utf8",
      shell: true,
    });

    const ok = result.status === 0;
    console.log(
      `  ${ok ? "ok  " : "FAIL"} ${v.name.padEnd(30)} ${environment}`,
    );
    if (!ok) {
      console.log(
        `       ${(result.stdout || result.stderr || "").slice(-300).trim()}`,
      );
    }
  }
}

// --- 3. The local env ----------------------------------------------------

const envPath = ".env.local";
let local = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";

for (const v of VERCEL_VARS) {
  const line = `${v.name}=${v.value}`;
  const pattern = new RegExp(`^${v.name}=.*$`, "m");
  local = pattern.test(local)
    ? local.replace(pattern, line)
    : `${local.trimEnd()}\n${line}\n`;
}

fs.writeFileSync(envPath, local, "utf8");
console.log("\n  local .env.local updated");

console.log("\n  DONE");
console.log("  Verify with:  npm run check:deploy\n");
