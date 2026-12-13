import assert from "node:assert/strict";
import { isSuspended, SUSPENDED_MESSAGE } from "../src/lib/suspension-check.ts";

let passed = 0;
const failures: string[] = [];

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    failures.push(`${name}: ${(error as Error).message}`);
  }
}

test("a user with the flag in user_metadata is suspended", () => {
  // This is the case that was broken: the admin surface writes the flag to
  // user_metadata, and the check looked at app_metadata first, which always
  // exists, so it never saw it.
  assert.equal(
    isSuspended({ id: "u1", user_metadata: { suspended: true } }),
    true,
  );
});

test("a user with the flag in app_metadata is suspended", () => {
  assert.equal(
    isSuspended({ id: "u1", app_metadata: { suspended: true } }),
    true,
  );
});

test("the provider in app_metadata does not hide the flag in user_metadata", () => {
  // Every real user has app_metadata carrying the provider, so this is the
  // shape the check actually sees.
  assert.equal(
    isSuspended({
      id: "u1",
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: { suspended: true },
    }),
    true,
  );
});

test("a user who is not suspended is not suspended", () => {
  assert.equal(
    isSuspended({
      id: "u1",
      app_metadata: { provider: "email" },
      user_metadata: { suspended: false, full_name: "A Person" },
    }),
    false,
  );
});

test("nobody signed in is not suspended", () => {
  assert.equal(isSuspended(null), false);
});

test("the message does not say the account is suspended", () => {
  // Saying so would confirm the address exists, which turns the form into
  // an account-enumeration oracle.
  assert.equal(SUSPENDED_MESSAGE.includes("suspend"), false);
  assert.equal(SUSPENDED_MESSAGE.includes("Suspend"), false);
});

if (failures.length) {
  console.error(`\nFAIL ${failures.length} suspension test(s)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`PASS ${passed} suspension tests`);
