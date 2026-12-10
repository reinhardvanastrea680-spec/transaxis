#!/usr/bin/env node
/**
 * Checks the rate limiter, with a captcha the server will accept.
 *
 *   node scripts/probe-rate-limit.tmp.mjs
 *
 * The captcha is checked BEFORE the limiter spends its budget, so a request
 * without a token is refused by the captcha and never reaches the limiter.
 * That is correct — it means a bot cannot burn a real user's allowance — but
 * it also means the limiter can only be tested with a valid token.
 *
 * This starts a server with Cloudflare's always-pass test key so a valid
 * token can be sent.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const TEST_SECRET = "1x0000000000000000000000000000000AA";
const TEST_SITE_KEY = "1x00000000000000000000AA";
const CAPTCHA = "XXXX.DUMMY.TOKEN.XXXX";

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

function testEnvironment() {
  const env = { ...process.env };
  const localEnv = path.join(repoRoot, ".env.local");
  if (fs.existsSync(localEnv)) {
    for (const line of fs.readFileSync(localEnv, "utf8").split(/\r?\n/)) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (!m) continue;
      let v = m[2].trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      ) {
        v = v.slice(1, -1);
      }
      env[m[1]] ??= v;
    }
  }
  env.TURNSTILE_SECRET_KEY = TEST_SECRET;
  env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = TEST_SITE_KEY;
  env.TURNSTILE_REQUIRED = "true";
  env.TURNSTILE_ALLOWED_HOSTNAMES = "";
  return env;
}

const port = await freePort();
const app = `http://127.0.0.1:${port}`;

const server = spawn(
  "npm",
  ["run", "start", "--", "--hostname", "127.0.0.1", "--port", String(port)],
  { env: testEnvironment(), stdio: ["ignore", "pipe", "pipe"], shell: true },
);

let output = "";
server.stdout.on("data", (d) => {
  output += d.toString();
});
server.stderr.on("data", (d) => {
  output += d.toString();
});

async function waitForServer() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`${app}/login`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) return true;
    } catch {
      /* not up */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

try {
  if (!(await waitForServer())) {
    console.error("the server did not come up:\n", output.slice(-800));
    process.exit(1);
  }

  const email = `rl-probe-${Date.now()}@example.org`;
  const statuses = [];

  console.log(`\n  rate limiting, with a valid captcha\n`);

  for (let i = 0; i < 6; i += 1) {
    const res = await fetch(`${app}/api/auth/otp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, turnstileToken: CAPTCHA }),
    });
    const body = await res.text();
    statuses.push(res.status);
    console.log(
      `    attempt ${i + 1}: ${res.status}  ` +
        `retry-after=${res.headers.get("retry-after") ?? "-"}  ${body.slice(0, 60)}`,
    );
  }

  const refused = statuses.indexOf(429);
  console.log(`\n  statuses: ${statuses.join(", ")}`);
  console.log(`  refused at attempt: ${refused === -1 ? "never" : refused + 1}`);
  console.log(
    refused > 0
      ? "  PASS — the limiter refused the request"
      : "  FAIL — the limiter never refused",
  );
  console.log(`  expected: a refusal after 3 attempts (the per-address budget)`);
} finally {
  server.kill();
  console.log("\n  the server has been shut down\n");
}
