#!/usr/bin/env node
/**
 * The Turnstile check, exercised against Cloudflare's official test keys.
 *
 *   node scripts/turnstile.test.ts
 *
 * Cloudflare publishes test keys that always pass and always fail, so the
 * verification path can be tested for real without owning a widget. The test
 * calls the same function the auth routes call, so it covers the network
 * round-trip and not just the shape of the code.
 *
 * The test keys are public and are documented by Cloudflare for exactly this
 * purpose. They are not secrets.
 */

import assert from "node:assert/strict";

import { verifyTurnstile } from "../src/lib/turnstile.ts";

/** Cloudflare's documented "always passes" secret. */
const PASSING_SECRET = "1x0000000000000000000000000000000AA";
/** Cloudflare's documented "always fails" secret. */
const FAILING_SECRET = "2x0000000000000000000000000000000AA";

const DUMMY_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

let failures = 0;

function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      console.log(`  ok   ${name}`);
    })
    .catch((error: unknown) => {
      failures += 1;
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  FAIL ${name}\n         ${message}`);
    });
}

const saved = {
  secret: process.env.TURNSTILE_SECRET_KEY,
  required: process.env.TURNSTILE_REQUIRED,
  allowed: process.env.TURNSTILE_ALLOWED_HOSTNAMES,
};

async function main() {
  await test("a valid token passes verification", async () => {
    process.env.TURNSTILE_SECRET_KEY = PASSING_SECRET;
    process.env.TURNSTILE_REQUIRED = "true";
    delete process.env.TURNSTILE_ALLOWED_HOSTNAMES;

    const outcome = await verifyTurnstile(DUMMY_TOKEN, "signup");
    assert.equal(outcome.ok, true, outcome.reason ?? "verification failed");
  });

  await test("an invalid token is refused", async () => {
    process.env.TURNSTILE_SECRET_KEY = FAILING_SECRET;

    const outcome = await verifyTurnstile(DUMMY_TOKEN, "signup");
    assert.equal(outcome.ok, false, "a bad token was accepted");
  });

  await test("a missing token is refused", async () => {
    process.env.TURNSTILE_SECRET_KEY = PASSING_SECRET;

    const outcome = await verifyTurnstile(undefined, "signup");
    assert.equal(outcome.ok, false, "a missing token was accepted");
    assert.match(outcome.reason ?? "", /captcha/i);
  });

  await test("an empty token is refused", async () => {
    process.env.TURNSTILE_SECRET_KEY = PASSING_SECRET;

    const outcome = await verifyTurnstile("", "signup");
    assert.equal(outcome.ok, false, "an empty token was accepted");
  });

  await test("no secret and not required lets the request through", async () => {
    delete process.env.TURNSTILE_SECRET_KEY;
    process.env.TURNSTILE_REQUIRED = "false";

    const outcome = await verifyTurnstile(undefined, "signup");
    assert.equal(outcome.ok, true, outcome.reason ?? "refused");
  });

  await test("no secret but required refuses, so a missing key fails loudly", async () => {
    delete process.env.TURNSTILE_SECRET_KEY;
    process.env.TURNSTILE_REQUIRED = "true";

    const outcome = await verifyTurnstile(undefined, "signup");
    assert.equal(outcome.ok, false, "a missing captcha key was allowed");
    assert.match(outcome.reason ?? "", /not configured/i);
  });

  await test("a hostname outside the allowlist is refused", async () => {
    process.env.TURNSTILE_SECRET_KEY = PASSING_SECRET;
    process.env.TURNSTILE_ALLOWED_HOSTNAMES = "transaxis.com.ng";

    // Cloudflare's test key reports no hostname, so with an allowlist set the
    // empty hostname must not pass.
    const outcome = await verifyTurnstile(DUMMY_TOKEN, "signup");
    assert.equal(outcome.ok, false, "a token from an unknown hostname passed");
  });

  // Restore whatever the environment had, so this test does not change how
  // the rest of the suite behaves.
  if (saved.secret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
  else process.env.TURNSTILE_SECRET_KEY = saved.secret;
  if (saved.required === undefined) delete process.env.TURNSTILE_REQUIRED;
  else process.env.TURNSTILE_REQUIRED = saved.required;
  if (saved.allowed === undefined) delete process.env.TURNSTILE_ALLOWED_HOSTNAMES;
  else process.env.TURNSTILE_ALLOWED_HOSTNAMES = saved.allowed;
}

await main();

if (failures) {
  console.log(`\nFAIL ${failures} turnstile test(s)\n`);
  process.exit(1);
}

console.log("\nPASS 7 turnstile tests\n");
