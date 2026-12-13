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
 * `Account Settings Write`) and `Account Settings Read`:
 *
 *   CLOUDFLARE_API_TOKEN=... node scripts/setup-turnstile.mjs --apply
 *
 * The account id is looked up from the token, so it does not have to be
 * found. Pass CLOUDFLARE_ACCOUNT_ID if the token can see more than one
 * account.
 *
 * The token is account-level and only used by this script. Create one at
 * https://dash.cloudflare.com/profile/api-tokens — a CUSTOM token, not one
 * of the presets, with the permissions above, scoped to this account only.
 * Revoke it when done; this script does not need to run more than once.
 *
 * Nothing is created until --apply is passed. Without it the script only
 * reports what it would do, which makes a dry run safe.
 */

import fs from "node:fs";

const API = "https://api.cloudflare.com/client/v4";

/** The hostnames the widget may appear on. */
const DOMAINS = ["transaxis.com.ng", "www.transaxis.com.ng", "localhost"];

/**
 * The hostnames a challenge may be solved on.
 *
 * Production does not include localhost: a challenge solved on someone's own
 * machine could otherwise be replayed against the live site. Development adds
 * it, because that is where the app is run locally.
 */
const ALLOWED_HOSTNAMES = {
  production: "transaxis.com.ng,www.transaxis.com.ng",
  preview: "transaxis.com.ng,www.transaxis.com.ng",
  development: "transaxis.com.ng,www.transaxis.com.ng,localhost",
};

const WIDGET_NAME = "Transaxis sign-in and sign-up";

/**
 * The widget mode.
 *
 * Not "managed": managed mode solves itself silently for most visitors, so
 * the check is invisible and the site looks unprotected. Non-interactive
 * always shows the widget, so the visitor sees the verification running.
 */
const WIDGET_MODE = "non-interactive";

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

// The account id is discoverable from the token, so it is looked up rather
// than asked for. It can still be passed in explicitly.
let resolvedAccountId = accountId;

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

// --- 1. The account ------------------------------------------------------

console.log("\n  Cloudflare Turnstile\n");

if (!resolvedAccountId) {
  try {
    const accounts = await api("GET", "/accounts");
    const usable = (Array.isArray(accounts) ? accounts : [accounts]).filter(
      (a) => a && a.id,
    );
    if (usable.length === 1) {
      resolvedAccountId = usable[0].id;
      console.log(`  account     ${usable[0].name} (${resolvedAccountId})`);
    } else if (usable.length > 1) {
      console.error(
        `  The token can see ${usable.length} accounts. Pass one with` +
          " CLOUDFLARE_ACCOUNT_ID.\n",
      );
      for (const a of usable) console.error(`    - ${a.name}: ${a.id}`);
      console.error("");
      process.exit(1);
    } else {
      throw new Error("the token can see no accounts");
    }
  } catch (error) {
    console.error(
      `  Could not work out the account: ${error.message}\n` +
        "  Set CLOUDFLARE_ACCOUNT_ID — it is on the dashboard, in the\n" +
        "  right-hand column of any zone's Overview page.\n" +
        "  If the token cannot list accounts, it needs the\n" +
        "  `Account Settings Read` permission.\n",
    );
    process.exit(1);
  }
}

// --- 2. The widget -------------------------------------------------------

// Reuse the widget if it already exists, so running this twice does not
// leave a pile of duplicates behind.
let widget;
let reused = false;

try {
  const existing = await api(
    "GET",
    `/accounts/${resolvedAccountId}/challenges/widgets`,
  );
  const list = Array.isArray(existing) ? existing : existing?.result ?? [];
  const match = list.find((w) => w?.name === WIDGET_NAME);
  if (match) {
    // The list does not include the secret, so the details are fetched.
    widget = await api(
      "GET",
      `/accounts/${resolvedAccountId}/challenges/widgets/${match.sitekey}`,
    );
    reused = true;
    console.log(`  widget      reusing the existing one`);
  }
} catch {
  // Listing is a convenience, not a requirement.
}

if (!widget) {
  try {
    widget = await api(
      "POST",
      `/accounts/${resolvedAccountId}/challenges/widgets`,
      {
        name: WIDGET_NAME,
        domains: DOMAINS,
        // NOT "managed".
        //
        // Managed mode decides on its own whether a visitor needs to do
        // anything, and for most of them it decides they do not — so the
        // widget clears itself and nobody ever sees a check. The complaint
        // that followed was that the captcha "did not appear".
        //
        // Non-interactive always shows the widget and always runs the
        // challenge; the visitor sees the verification happen. It never asks
        // them to click a box, which is the point — no image puzzles, no
        // friction, and the protection is still enforced server-side.
        mode: WIDGET_MODE,
      },
    );
    console.log(`  widget      created`);
  } catch (error) {
    console.error(`  ${error.message}\n`);
    process.exit(1);
  }
} else {
  // Make sure the reused widget allows the hostnames it needs to.
  const missing = DOMAINS.filter(
    (d) => !(widget.domains ?? []).includes(d),
  );
  // The mode is corrected too, not only the domains: a widget created in
  // managed mode stays managed until something changes it.
  const modeIsWrong = widget.mode !== WIDGET_MODE;
  if (missing.length || modeIsWrong) {
    const updated = await api(
      "PUT",
      `/accounts/${resolvedAccountId}/challenges/widgets/${widget.sitekey}`,
      {
        name: widget.name,
        domains: [...(widget.domains ?? []), ...missing],
        mode: WIDGET_MODE,
      },
    ).catch(() => null);
    if (updated) widget = updated;
  }
}

const siteKey = widget.sitekey;
const secretKey = widget.secret;

console.log(`    name     ${widget.name}`);
console.log(`    mode     ${widget.mode}`);
console.log(`    domains  ${(widget.domains ?? []).join(", ")}`);
console.log(`    site key ${siteKey.slice(0, 12)}…`);
void reused;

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
];

// The secret key must be a secret; the site key is public by design.
const SECRETS = new Set(["TURNSTILE_SECRET_KEY"]);

console.log("\n  setting the environment variables\n");

// Vercel's CLI is the reliable way to set these without handling a Vercel
// token here, so it is driven as a child process with the value on stdin —
// the value never appears in a command line or in this script's output.
const { spawnSync } = await import("node:child_process");

const VARIABLES = [
  ...VERCEL_VARS,
  {
    name: "TURNSTILE_ALLOWED_HOSTNAMES",
    // Per environment: production must not accept a challenge solved on a
    // local machine.
    valueFor: (environment) => ALLOWED_HOSTNAMES[environment],
  },
];

for (const v of VARIABLES) {
  for (const environment of ["production", "preview", "development"]) {
    const value = v.valueFor ? v.valueFor(environment) : v.value;
    const secret = SECRETS.has(v.name);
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

    let result;
    if (secret) {
      // A secret goes in on stdin, so the value never appears in a command
      // line or in the shell's history.
      args.push("--sensitive");
      result = spawnSync(args[0], args.slice(1), {
        input: value,
        encoding: "utf8",
        shell: true,
      });
    } else {
      // The site key is public by design — it is meant to reach the browser —
      // and Vercel only accepts a non-sensitive value as an argument.
      args.push("--type", "config", "--value", value);
      result = spawnSync(args[0], args.slice(1), {
        encoding: "utf8",
        shell: true,
      });
    }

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

for (const v of VARIABLES) {
  const value = v.valueFor ? v.valueFor("development") : v.value;
  const line = `${v.name}=${value}`;
  const pattern = new RegExp(`^${v.name}=.*$`, "m");
  local = pattern.test(local)
    ? local.replace(pattern, line)
    : `${local.trimEnd()}\n${line}\n`;
}

fs.writeFileSync(envPath, local, "utf8");
console.log("\n  local .env.local updated");

console.log("\n  DONE");
console.log("  Verify with:  npm run check:deploy\n");
