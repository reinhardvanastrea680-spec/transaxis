import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { safeAuthRedirect } from "../src/lib/auth-redirect.ts";
import { getOAuthCallbackUrl } from "../src/lib/supabase/site-url.ts";

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try { fn(); passed += 1; }
  catch (error) { failures.push(`${name}: ${(error as Error).message}`); }
}

test("keeps same-origin return paths and defaults to the normal dashboard", () => {
  assert.equal(safeAuthRedirect("/platform-admin"), "/platform-admin");
  assert.equal(safeAuthRedirect("/inventory?warehouse=main"), "/inventory?warehouse=main");
  assert.equal(safeAuthRedirect(null), "/dashboard");
  assert.equal(safeAuthRedirect(""), "/dashboard");
});

test("blocks external and protocol-relative redirect targets", () => {
  for (const value of ["https://evil.example", "//evil.example", "javascript:alert(1)", "platform-admin"]) {
    assert.equal(safeAuthRedirect(value), "/dashboard");
  }
});

test("the Supabase OAuth callback preserves the requested return path", () => {
  const callback = new URL(getOAuthCallbackUrl("https://transaxis.com.ng", "/platform-admin"));
  assert.equal(callback.pathname, "/auth/callback");
  assert.equal(callback.searchParams.get("next"), "/platform-admin");
  assert.equal(getOAuthCallbackUrl("https://transaxis.com.ng"), "https://transaxis.com.ng/auth/callback");
});

test("password login uses the validated next path instead of hardcoded dashboard", () => {
  // The form is where the redirect is applied now; the page only reads the
  // query string and hands the value over.
  const page = readFileSync("src/app/login/page.tsx", "utf8");
  assert.match(page, /next=\{first\(params\.next\)\}/);

  const form = readFileSync("src/app/login/login-form.tsx", "utf8");
  assert.match(form, /safeAuthRedirect\(next\)/);
  assert.doesNotMatch(form, /router\.push\("\/dashboard"\)/);
  assert.match(form, /router\.push\(destination\)/);
  assert.match(form, /api\/auth\/google\/start\?next=\$\{encodeURIComponent\(destination\)\}/);
});

test("Google OAuth carries the return path through its secure cookie and callback", () => {
  const start = readFileSync("src/app/api/auth/google/start/route.ts", "utf8");
  const callback = readFileSync("src/app/api/auth/google/callback/route.ts", "utf8");
  assert.match(start, /getOAuthCallbackUrl\(origin, next\)/);
  assert.match(start, /cookies\.set\(OAUTH_NEXT_COOKIE, next, options\)/);
  assert.match(callback, /safeAuthRedirect\(request\.cookies\.get\(OAUTH_NEXT_COOKIE\)/);
  assert.match(callback, /NextResponse\.redirect\(`\$\{base\}\$\{next\}`\)/);
  assert.doesNotMatch(callback, /NextResponse\.redirect\(`\$\{base\}\/dashboard`\)/);
});

if (failures.length) {
  console.error(`FAIL ${failures.length} auth redirect test(s)`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`PASS ${passed} auth redirect tests`);
