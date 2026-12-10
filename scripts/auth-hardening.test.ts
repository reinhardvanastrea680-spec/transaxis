import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  AUTH_LIMITS,
  RateLimiter,
  clientIp,
  rateLimitHeaders,
} from "../src/lib/rate-limit.ts";
import {
  isTurnstileRequired,
} from "../src/lib/turnstile.ts";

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

/** Every source file, so a check cannot be fooled by one directory. */
function sourceFiles(root = "src"): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(root)) {
    const path = join(root, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(path);
  }
  return out;
}

test("the limiter allows requests until the limit and then blocks", () => {
  const now = 1_000_000;
  const limiter = new RateLimiter(() => now);
  const rule = { limit: 3, windowMs: 10_000 };

  assert.equal(limiter.attempt("ip", rule).allowed, true);
  assert.equal(limiter.attempt("ip", rule).allowed, true);
  assert.equal(limiter.attempt("ip", rule).allowed, true);

  const blocked = limiter.attempt("ip", rule);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds > 0);
});

test("the window slides, so old requests stop counting", () => {
  let now = 1_000_000;
  const limiter = new RateLimiter(() => now);
  const rule = { limit: 2, windowMs: 5_000 };

  limiter.attempt("ip", rule);
  limiter.attempt("ip", rule);
  assert.equal(limiter.check("ip", rule).allowed, false);

  now += 5_001;
  assert.equal(limiter.check("ip", rule).allowed, true);
});

test("checking does not consume the budget, so failures can be counted separately", () => {
  const limiter = new RateLimiter(() => 1_000);
  const rule = { limit: 2, windowMs: 60_000 };

  limiter.check("acct", rule);
  limiter.check("acct", rule);
  assert.equal(limiter.check("acct", rule).remaining, 2);

  limiter.hit("acct", rule);
  assert.equal(limiter.check("acct", rule).remaining, 1);

  limiter.reset("acct");
  assert.equal(limiter.check("acct", rule).remaining, 2);
});

test("buckets are independent and pruning drops dead ones", () => {
  let now = 1_000;
  const limiter = new RateLimiter(() => now);
  const rule = { limit: 1, windowMs: 1_000 };

  limiter.hit("a", rule);
  assert.equal(limiter.check("a", rule).allowed, false);
  assert.equal(limiter.check("b", rule).allowed, true);

  now += 10_000;
  limiter.prune(1_000);
  assert.equal(limiter.check("a", rule).allowed, true);
});

test("auth limits exist for every auth surface", () => {
  for (const key of [
    "signinIp",
    "signinAccount",
    "otpRequestIp",
    "otpRequestAccount",
    "otpVerifyIp",
    "otpVerifyAccount",
    "recoverIp",
  ] as const) {
    const rule = AUTH_LIMITS[key];
    assert.ok(rule, `missing limit: ${key}`);
    assert.ok(rule.limit > 0, `limit must be positive: ${key}`);
    assert.ok(rule.windowMs >= 60_000, `window too short: ${key}`);
  }
});

test("the client address falls back sensibly and never leaks a header blob", () => {
  const request = new Request("https://example.com", {
    headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" },
  });
  assert.equal(clientIp(request), "203.0.113.9");

  const bare = new Request("https://example.com");
  assert.equal(bare.headers.get("x-forwarded-for"), null);
  assert.equal(clientIp(bare), "unknown");
});

test("a blocked response carries a retry-after header", () => {
  const headers = rateLimitHeaders({
    allowed: false,
    remaining: 0,
    retryAfterSeconds: 42,
    limit: 5,
  });
  assert.equal(headers["retry-after"], "42");
  assert.equal(headers["x-ratelimit-remaining"], "0");
});

test("turnstile is required in production and optional in development", () => {
  const env = process.env as Record<string, string | undefined>;
  const previous = env.NODE_ENV;
  const previousRequired = env.TURNSTILE_REQUIRED;
  try {
    delete env.TURNSTILE_REQUIRED;
    env.NODE_ENV = "production";
    assert.equal(isTurnstileRequired(), true);
    env.NODE_ENV = "development";
    assert.equal(isTurnstileRequired(), false);

    env.TURNSTILE_REQUIRED = "false";
    env.NODE_ENV = "production";
    assert.equal(isTurnstileRequired(), false);
    env.TURNSTILE_REQUIRED = "true";
    assert.equal(isTurnstileRequired(), true);
  } finally {
    if (previous === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = previous;
    if (previousRequired === undefined) delete env.TURNSTILE_REQUIRED;
    else env.TURNSTILE_REQUIRED = previousRequired;
  }
});

test("the Supabase key is never exposed to the browser", () => {
  const files = sourceFiles();
  for (const file of files) {
    const source = readFileSync(file, "utf8");

    // The two modules allowed to name the public key variable are the
    // accessor that reads it and the guard that fronts it — and only
    // because of the transition fallback.
    if (
      file === "src\\lib\\supabase\\keys.ts" ||
      file === "src/lib/supabase/keys.ts" ||
      file === "src\\lib\\supabase\\server-keys.ts" ||
      file === "src/lib/supabase/server-keys.ts"
    ) {
      continue;
    }

    assert.doesNotMatch(
      source,
      /NEXT_PUBLIC_SUPABASE_ANON_KEY/,
      `${file} still references the public anon key`,
    );
    assert.doesNotMatch(
      source,
      /createBrowserClient/,
      `${file} still creates a browser Supabase client`,
    );
    assert.doesNotMatch(
      source,
      /@\/lib\/supabase\/client/,
      `${file} still imports the browser Supabase client`,
    );
  }
});

test("the browser talks only to our own auth routes", () => {
  const login = readFileSync("src/app/login/login-form.tsx", "utf8");
  assert.match(login, /\/api\/auth\/signin/);
  assert.match(login, /\/api\/auth\/otp/);
  assert.match(login, /\/api\/auth\/verify-otp/);
  assert.match(login, /Turnstile/);

  const navbar = readFileSync("src/components/navbar.tsx", "utf8");
  assert.match(navbar, /\/api\/auth\/session/);
  assert.match(navbar, /\/api\/auth\/signout/);

  const recovery = readFileSync("src/components/recovery-link-handler.tsx", "utf8");
  assert.match(recovery, /\/api\/auth\/recover/);

  const onboarding = readFileSync("src/app/onboarding/page.tsx", "utf8");
  assert.match(onboarding, /\/api\/auth\/session/);

  const pod = readFileSync("src/components/pod-capture.tsx", "utf8");
  assert.match(pod, /\/api\/pods\/upload/);
});

test("the code the app accepts matches the code the app asks for", () => {
  // Supabase's code length is a project setting, not a constant: this project
  // issues an eight-digit code. Guessing six would have rejected every code
  // the app actually sent, so the form and the server must both accept a
  // range rather than a fixed width.
  const verify = readFileSync("src/app/api/auth/verify-otp/route.ts", "utf8");
  assert.match(verify, /\^\\d\{6,10\}\$/);

  const form = readFileSync("src/app/login/login-form.tsx", "utf8");
  assert.match(form, /maxLength=\{10\}/);

  // No copy may promise a width the code does not have.
  for (const file of [
    "src/app/api/auth/otp/route.ts",
    "src/app/api/auth/verify-otp/route.ts",
    "src/app/login/login-form.tsx",
  ]) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(
      source,
      /six-digit|6-digit/i,
      `${file} promises a six-digit code`,
    );
  }
});

test("the content security policy allows the captcha to load", () => {
  // The CSP has to name Cloudflare in three places or the browser refuses the
  // widget: the script itself, the iframe it renders into, and the calls it
  // makes back. Missing any one of them means the captcha silently never
  // appears — the form still works, so nothing looks broken until the
  // server starts refusing requests for a token that was never solved.
  const config = readFileSync("next.config.ts", "utf8");

  // The directives are built with template literals and can wrap over
  // several lines, so the check looks at the whole config rather than one
  // line of it.
  for (const directive of ["script-src", "connect-src", "frame-src"]) {
    assert.ok(
      config.includes(directive),
      `the CSP has no ${directive} directive`,
    );
  }

  // Each of the three must name the Turnstile origin. Counting the
  // references catches a directive that was added without it.
  const references = config.match(/TURNSTILE_ORIGIN/g) ?? [];
  assert.ok(
    references.length >= 4,
    `the CSP names Cloudflare only ${references.length} times — one of script-src, connect-src or frame-src is missing it`,
  );

  // And the origin must be the real one.
  assert.match(config, /TURNSTILE_ORIGIN = "https:\/\/challenges\.cloudflare\.com"/);
});

test("every template that can carry the code does carry it", () => {
  // Supabase picks the template by the state of the address: an address that
  // has confirmed its email gets the sign-in template, while a new or
  // unconfirmed address gets the confirmation template — because the sign-in
  // call also creates the account. Account creation therefore lands on the
  // confirmation template, so a code in only one of them leaves new signups
  // with nothing to type.
  for (const file of ["magic-link.html", "confirmation.html"]) {
    const html = readFileSync(`supabase/templates/${file}`, "utf8");
    assert.match(
      html,
      /\{\{ \.Token \}\}/,
      `${file} does not carry the one-time code`,
    );
    // The link stays as a fallback: a user who clicks it still signs in.
    assert.match(html, /\{\{ \.ConfirmationURL \}\}/, `${file} lost its link`);
  }

  // The generator is the source of truth for the bodies, so it has to ask for
  // the code in both templates too — otherwise a regeneration drops it.
  const generator = readFileSync("scripts/build-email-templates.mjs", "utf8");
  const codeBlocks = generator.match(/code:\s*true/g) ?? [];
  assert.equal(
    codeBlocks.length,
    2,
    "the generator asks for the code in only one template",
  );
});

test("the captcha is checked before the limiter spends its budget", () => {
  // A budget spent on a request that was going to be refused anyway is a
  // budget an attacker can burn for free: a bot that cannot solve the
  // challenge would still use up the allowance, and every real user behind
  // the same address would be locked out.
  for (const file of [
    "src/app/api/auth/otp/route.ts",
    "src/app/api/auth/verify-otp/route.ts",
    "src/app/api/auth/signin/route.ts",
  ]) {
    const source = readFileSync(file, "utf8");
    const captcha = source.indexOf("verifyTurnstile(");
    const spend = source.indexOf("spendLimit(");
    assert.ok(captcha !== -1, `${file} does not check the captcha`);
    assert.ok(spend !== -1, `${file} does not rate limit`);
    assert.ok(
      captcha < spend,
      `${file} spends its rate-limit budget before checking the captcha`,
    );
  }
});

test("no source file reads the Supabase credentials directly", () => {
  // The public variables were deleted from the deployment. A file that still
  // reads one gets `undefined` at runtime and crashes — which is exactly
  // what happened to the staff page, which read
  // `process.env.NEXT_PUBLIC_SUPABASE_URL` for its service client.
  //
  // Every source file must go through the server-only accessor instead. The
  // accessor itself is the one place the old names may appear, as a
  // fallback.
  // The accessor may name the old variables as a fallback. The guard module
  // is separate, because the `server-only` package throws outside a React
  // server context and a plain Node script has to read the accessor.
  const allowed = new Set([
    "src/lib/supabase/keys.ts",
    "src/lib/supabase/server-keys.ts",
  ]);
  const offenders: string[] = [];

  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      walk(join(dir, entry.name));
    }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (!/\.(ts|tsx)$/.test(entry.name)) continue;
      const rel = join(dir, entry.name).replace(/\\/g, "/");
      if (allowed.has(rel)) continue;
      const source = readFileSync(rel, "utf8");
      if (
        source.includes("NEXT_PUBLIC_SUPABASE_URL") ||
        source.includes("NEXT_PUBLIC_SUPABASE_ANON_KEY")
      ) {
        offenders.push(rel);
      }
    }
  };

  walk("src");

  assert.deepEqual(
    offenders,
    [],
    `these files read the deleted public variables: ${offenders.join(", ")}`,
  );
});

test("every auth route rate limits and checks the captcha", () => {
  // The limiter lives in one module so there is a single set of budgets.
  const limiter = readFileSync("src/lib/rate-limit.ts", "utf8");
  assert.match(limiter, /authLimiter/);

  const signin = readFileSync("src/app/api/auth/signin/route.ts", "utf8");
  assert.match(signin, /spendLimit|checkLimit/);
  assert.match(signin, /verifyTurnstile/);

  const otp = readFileSync("src/app/api/auth/otp/route.ts", "utf8");
  assert.match(otp, /spendLimit|checkLimit/);
  assert.match(otp, /verifyTurnstile/);
  assert.match(otp, /signInWithOtp/);

  const verify = readFileSync("src/app/api/auth/verify-otp/route.ts", "utf8");
  assert.match(verify, /spendLimit|checkLimit/);
  assert.match(verify, /verifyOtp/);

  const recover = readFileSync("src/app/api/auth/recover/route.ts", "utf8");
  assert.match(recover, /spendLimit|checkLimit/);
});

test("the anon key is read from a server-only variable", () => {
  const keys = readFileSync("src/lib/supabase/keys.ts", "utf8");
  assert.match(keys, /SUPABASE_ANON_KEY/);

  // The guard is a separate module, because `server-only` throws outside a
  // React server context and a plain Node script has to read the accessor.
  const guard = readFileSync("src/lib/supabase/server-keys.ts", "utf8");
  assert.match(guard, /import "server-only"/);
  assert.match(guard, /supabaseAnonKey/);

  const server = readFileSync("src/lib/supabase/server.ts", "utf8");
  assert.match(server, /supabaseAnonKey/);
  assert.doesNotMatch(server, /NEXT_PUBLIC_SUPABASE_ANON_KEY/);
});

if (failures.length) {
  console.error(`FAIL ${failures.length} auth hardening test(s)`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`PASS ${passed} auth hardening tests`);
