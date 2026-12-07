import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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

const shell = readFileSync("src/components/app-shell.tsx", "utf8");
const layout = readFileSync("src/app/layout.tsx", "utf8");
const client = readFileSync("src/app/platform-admin/platform-admin-client.tsx", "utf8");

test("the organisation navbar is not rendered on the platform admin route", () => {
  // The root layout renders AppShell, not Navbar directly, so the shell can
  // decide per route.
  assert.doesNotMatch(layout, /<Navbar\s*\/>/);
  assert.match(layout, /<AppShell>\{children\}<\/AppShell>/);
  // The shell lists /platform-admin as a standalone route.
  assert.match(shell, /STANDALONE_ROUTES\s*=\s*\["\/platform-admin"\]/);
  assert.match(shell, /if \(isStandalone\(pathname\)\)/);
});

test("the standalone shell returns children without organisation chrome", () => {
  // Isolate only the standalone branch, up to the normal-route return.
  const start = shell.indexOf("if (isStandalone(pathname))");
  const standaloneBranch = shell.slice(start, shell.indexOf("return (", start));
  assert.doesNotMatch(standaloneBranch, /<Navbar/);
  assert.doesNotMatch(standaloneBranch, /<CookieConsent/);
  assert.doesNotMatch(standaloneBranch, /<FaqChatWidget/);
  assert.match(standaloneBranch, /return <>\{children\}<\/>/);
  // They are rendered for every other route.
  assert.match(shell, /<Navbar\s*\/>/);
  assert.match(shell, /<CookieConsent\s*\/>/);
  assert.match(shell, /<FaqChatWidget\s*\/>/);
});

test("the admin page keeps its own header and never links to organisation modules", () => {
  assert.match(client, /Transaxis platform admin/);
  assert.match(client, /Platform administration/);

  // The organisation modules must not appear as links in the admin client.
  for (const route of [
    '"/dashboard"',
    '"/inventory"',
    '"/stocktaking"',
    '"/dispatch"',
    '"/reports"',
    '"/staff"',
    '"/billing"',
  ]) {
    assert.doesNotMatch(client, new RegExp(`href=\\{${route.replace(/"/g, '"')}\\}`, "g"));
    assert.doesNotMatch(client, new RegExp(`href="${route}"`, "g"));
  }
});

test("the admin client offers delete and suspend actions with confirmation", () => {
  assert.match(client, /deletePlatformAccount/);
  assert.match(client, /suspendPlatformAccount/);
  assert.match(client, /Delete this account\?/);
  assert.match(client, /Suspend this account\?/);
  assert.match(client, /Trash2/);
  assert.match(client, /AlertCircle/);
});

test("the platform admin no longer claims to be read-only", () => {
  assert.doesNotMatch(client, /Read-only/);
  assert.doesNotMatch(client, /Founder access/);
});

if (failures.length) {
  console.error(`FAIL ${failures.length} platform-admin shell test(s)`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`PASS ${passed} platform-admin shell tests`);
