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

test("mutating platform actions authenticate the caller before using the service key", () => {
  const actions = readFileSync("src/app/platform-admin/actions.ts", "utf8");

  // The guard must exist and be used by every mutating action.
  assert.match(actions, /async function requirePlatformAdmin\(\)/);
  assert.match(actions, /supabase\.auth\.getUser\(\)/);
  assert.match(actions, /isPlatformAdmin\(/);
  assert.match(actions, /PLATFORM_ADMIN_EMAILS/);
  assert.match(actions, /PLATFORM_ADMIN_USER_IDS/);

  // The service-role client may only be obtained through the guard.
  const deleteAction = actions.slice(
    actions.indexOf("export async function deletePlatformAccount"),
    actions.indexOf("export async function suspendPlatformAccount"),
  );
  const suspendAction = actions.slice(actions.indexOf("export async function suspendPlatformAccount"));
  for (const source of [deleteAction, suspendAction]) {
    assert.match(source, /await requirePlatformAdmin\(\)/);
    assert.match(source, /if \(!auth\.ok\) return/);
    assert.doesNotMatch(source, /getServiceClient\(\)(?!\s*;?\s*$)/);
  }

  // The service client itself must never be created before the allowlist check.
  const guard = actions.slice(
    actions.indexOf("async function requirePlatformAdmin()"),
    actions.indexOf("export type DeleteResult"),
  );
  assert.ok(
    guard.indexOf("auth.getUser()") < guard.indexOf("getServiceClient()"),
    "the session must be checked before the service-role client is created",
  );
});

if (failures.length) {
  console.error(`FAIL ${failures.length} platform-admin shell test(s)`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`PASS ${passed} platform-admin shell tests`);
