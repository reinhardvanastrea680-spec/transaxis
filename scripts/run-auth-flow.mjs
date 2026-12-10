#!/usr/bin/env node
/**
 * Runs the account-creation end-to-end check against its own server.
 *
 *   node scripts/run-auth-flow.mjs
 *
 * The check proves the code path by creating real accounts, so it deletes
 * them again afterwards. Two things make it awkward to run by hand:
 *
 *   - It needs a running server, and starting one takes a port and a wait.
 *   - A real Turnstile widget cannot be solved outside a browser, so a
 *     server with the real secret key would refuse every request.
 *
 * So this starts a server configured with Cloudflare's documented
 * always-pass test key, runs the check against it, and shuts it down. The
 * test key accepts the dummy token, which is what lets the flow be proved
 * without a browser.
 *
 * The server this starts is a local one with the test key; it never touches
 * production.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Cloudflare's documented always-pass keys. */
const TEST_SECRET = "1x0000000000000000000000000000000AA";
const TEST_SITE_KEY = "1x00000000000000000000AA";

/** A free port, so two runs never collide. */
function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const port = await freePort();
const app = `http://127.0.0.1:${port}`;

console.log(`\n  starting a server on ${app}\n`);

/**
 * The environment the test server runs with.
 *
 * `next start` does NOT load any env file — only `next dev` does. A
 * production server reads the process environment, so the test key is
 * passed there.
 *
 * The real `.env.local` is read as well, because the server needs the
 * Supabase credentials. The Turnstile values are replaced with Cloudflare's
 * documented always-pass test key, so the dummy token verifies and the flow
 * can be proved without a browser.
 */
function testEnvironment() {
  const env = { ...process.env };

  // The real .env.local, so the Supabase credentials are present.
  const localEnv = path.join(repoRoot, ".env.local");
  if (fs.existsSync(localEnv)) {
    for (const line of fs.readFileSync(localEnv, "utf8").split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (!m) continue;
      let value = m[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      env[m[1]] ??= value;
    }
  }

  // The test key, overriding whatever the file held.
  env.TURNSTILE_SECRET_KEY = TEST_SECRET;
  env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = TEST_SITE_KEY;
  env.TURNSTILE_REQUIRED = "true";
  // Cloudflare's always-pass test key reports the hostname as
  // "example.com", which the real allowlist would reject. An empty
  // allowlist means any hostname is accepted, which is what a test server
  // wants.
  env.TURNSTILE_ALLOWED_HOSTNAMES = "";

  return env;
}

// The server runs with the test key, so the dummy token verifies.
const server = spawn(
  "npm",
  ["run", "start", "--", "--hostname", "127.0.0.1", "--port", String(port)],
  {
    env: testEnvironment(),
    stdio: ["ignore", "pipe", "pipe"],
    shell: true,
  },
);

let serverOutput = "";
server.stdout.on("data", (d) => {
  serverOutput += d.toString();
});
server.stderr.on("data", (d) => {
  serverOutput += d.toString();
});

/** Wait for the server to answer. */
async function waitForServer(timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${app}/login`, {
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1_000));
  }
  return false;
}

let exitCode = 1;

try {
  if (!(await waitForServer())) {
    console.error("  the server did not come up:\n");
    console.error(serverOutput.slice(-1_500));
    process.exitCode = 1;
  } else {
    const check = spawn(
      "node",
      ["scripts/auth-flow.e2e.mjs", app],
      {
        env: { ...process.env, TURNSTILE_TEST_MODE: "1" },
        stdio: "inherit",
        shell: true,
      },
    );

    exitCode = await new Promise((resolve) => {
      check.on("exit", (code) => resolve(code ?? 1));
    });
  }
} finally {
  server.kill();
  console.log("\n  the server has been shut down\n");
}

process.exit(exitCode);
