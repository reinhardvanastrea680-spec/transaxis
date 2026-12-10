#!/usr/bin/env node
/**
 * The account-creation flow, exercised end to end against a live server.
 *
 *   node scripts/auth-flow.e2e.mjs [baseUrl]
 *
 * The code is the intended way to sign up, but Supabase's email carries a
 * link as well. Until the templates are pushed, the link is the only thing in
 * the email — so both paths have to work, or account creation is broken for
 * whoever receives that email.
 *
 * This drives the app's own routes and checks the session that comes back.
 * It needs a running server and working Supabase credentials, so it is not
 * part of the fast test chain.
 *
 * It creates real accounts — that is how the code path is proved — so it
 * deletes them again at the end. A test that leaves accounts behind turns
 * the project's user list into a tip of test rubbish.
 */

import fs from "node:fs";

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
const url = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
const service = env.SUPABASE_SERVICE_ROLE_KEY;
const app = process.argv[2] ?? "http://127.0.0.1:3111";

if (!url || !service) {
  console.error("\n  No Supabase credentials in .env.local.\n");
  process.exit(1);
}

/**
 * The captcha token the test uses.
 *
 * Cloudflare publishes an always-pass test key, and the dummy token
 * "XXXX.DUMMY.TOKEN.XXXX" is accepted by it. With a real widget that token
 * is invalid — a real challenge has to be solved in a browser, which this
 * script cannot do.
 *
 * So the captcha is skipped when the server is not using the test key.
 * `TURNSTILE_TEST_MODE=1` forces the captcha on regardless, for a server
 * that has the test key configured.
 */
const USING_TEST_KEY = (env.TURNSTILE_SECRET_KEY ?? "").startsWith(
  "1x0000000000000000000000000000000AA",
);
const FORCE_CAPTCHA = process.env.TURNSTILE_TEST_MODE === "1";

const CAPTCHA = "XXXX.DUMMY.TOKEN.XXXX";

/**
 * The token to send, or null to send none.
 *
 * Sending no token is what a browser without a solved challenge sends, and
 * the server refuses it — which is the gate being tested elsewhere in this
 * script.
 */
function captchaToken() {
  if (FORCE_CAPTCHA) return CAPTCHA;
  return USING_TEST_KEY ? CAPTCHA : null;
}

const { createClient } = await import("@supabase/supabase-js");
const admin = createClient(url, service, {
  auth: { autoRefreshToken: false, persistSession: false },
});

let failures = 0;

function check(name, passed, detail) {
  if (!passed) failures += 1;
  console.log(`  ${passed ? "ok  " : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
}

/** Reads the session cookie out of a response and asks the app who it is. */
async function sessionFrom(res) {
  const setCookie = res.headers.get("set-cookie") ?? "";
  const cookie = setCookie
    .split(",")
    .map((c) => c.split(";")[0])
    .join("; ");
  const sRes = await fetch(`${app}/api/auth/session`, { headers: { cookie } });
  const body = await sRes.json().catch(() => null);
  return { setCookie, body };
}

const email = `e2e-${Date.now()}@example.org`;

/** Every address this run creates, so they can be removed afterwards. */
const created = new Set([email]);

console.log(`\n  account creation against ${app}\n`);

// --- 1. The code path ----------------------------------------------------

const otpRes = await fetch(`${app}/api/auth/otp`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, turnstileToken: captchaToken() }),
});
const otpBody = await otpRes.json().catch(() => ({}));
check(
  "a code request is accepted",
  otpRes.status === 200 && otpBody.success === true,
  `status ${otpRes.status}`,
);

// Read the code Supabase issued for that address.
const { data: link, error: linkError } = await admin.auth.admin.generateLink({
  type: "magiclink",
  email,
});
check("a code can be generated", !linkError, linkError?.message ?? "");
const code = link?.properties?.email_otp ?? "";
check(
  "Supabase issues a numeric code",
  /^[0-9]{6,10}$/.test(code),
  `${code.length} digits`,
);

const verifyRes = await fetch(`${app}/api/auth/verify-otp`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, code, turnstileToken: captchaToken() }),
});
const verifyBody = await verifyRes.json().catch(() => ({}));
check(
  "the code is accepted",
  verifyRes.status === 200 && verifyBody.success === true,
  `status ${verifyRes.status}`,
);

const { setCookie: codeCookie, body: codeBody } = await sessionFrom(verifyRes);
check(
  "the code returns a session",
  codeBody?.authenticated === true && codeBody?.email === email,
  codeBody?.email ?? "no session",
);
check("the session cookie is HttpOnly", /HttpOnly/i.test(codeCookie));

// A wrong code must not return a session.
const wrongRes = await fetch(`${app}/api/auth/verify-otp`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, code: "000000", turnstileToken: captchaToken() }),
});
const wrongBody = await sessionFrom(wrongRes);
check(
  "a wrong code returns no session",
  wrongRes.status >= 400 && wrongBody.body?.authenticated !== true,
  `status ${wrongRes.status}`,
);

// --- 2. The link path ----------------------------------------------------

// A separate address: a token is single-use, so the one the code path
// consumed cannot also be exchanged as a link.
const linkEmail = `${email}-link`;
created.add(linkEmail);
await fetch(`${app}/api/auth/otp`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: linkEmail, turnstileToken: captchaToken() }),
});

const { data: linkLink, error: linkLinkError } =
  await admin.auth.admin.generateLink({ type: "magiclink", email: linkEmail });
check("a link can be generated", !linkLinkError, linkLinkError?.message ?? "");

// The link in the email carries a token hash rather than a PKCE code when
// the link was generated by the admin API.
const tokenHash = linkLink?.properties?.hashed_token ?? "";
const callbackRes = await fetch(
  `${app}/auth/callback?token_hash=${encodeURIComponent(tokenHash)}&type=email&next=/onboarding`,
  { redirect: "manual" },
);
check("the emailed link is accepted", callbackRes.status === 307, `status ${callbackRes.status}`);

const { setCookie: linkCookie, body: linkBody } = await sessionFrom(callbackRes);
check(
  "the link returns a session",
  linkBody?.authenticated === true && linkBody?.email === linkEmail,
  linkBody?.email ?? "no session",
);
check("the link's cookie is HttpOnly", /HttpOnly/i.test(linkCookie));

// --- 3. The captcha gate -------------------------------------------------
//
// These two must always send NO token, whatever the server is configured
// with. That is the whole point: the gate refuses a request that has not
// solved a challenge.
//
// A server with no captcha configured refuses the request too, but for a
// different reason — the captcha is not set up. Both are a refusal, so
// both are a pass, and the reason is reported so a failure is diagnosable.

const noCaptcha = await fetch(`${app}/api/auth/otp`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: `${email}-nocaptcha` }),
});
const noCaptchaBody = await noCaptcha.json().catch(() => ({}));
check(
  "a request without a captcha is refused",
  noCaptcha.status === 400,
  `status ${noCaptcha.status} — ${noCaptchaBody.error ?? "no reason given"}`,
);

// And the verification route is captcha-gated too, because that is where a
// one-time code would be brute-forced.
const noCaptchaVerify = await fetch(`${app}/api/auth/verify-otp`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, code: "12345678", turnstileToken: null }),
});
const noCaptchaVerifyBody = await noCaptchaVerify.json().catch(() => ({}));
check(
  "verifying a code without a captcha is refused",
  noCaptchaVerify.status === 400,
  `status ${noCaptchaVerify.status} — ${noCaptchaVerifyBody.error ?? "no reason given"}`,
);

// --- 4. Clean up ---------------------------------------------------------
//
// The accounts created above are real. They are deleted here so the
// project's user list stays a list of people rather than a tip of test
// rubbish. The cleanup runs even when the checks failed, because a failed
// run still created accounts.

async function removeCreated() {
  let removed = 0;

  for (const address of created) {
    const { data } = await admin.auth.admin.listUsers({
      page: 1,
      perPage: 200,
    });
    const user = data?.users?.find(
      (u) => (u.email ?? "").toLowerCase() === address.toLowerCase(),
    );
    if (!user) continue;
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (!error) removed += 1;
  }

  return removed;
}

const removed = await removeCreated();
console.log(`\n  removed ${removed} test account(s)`);

// Read it back: a 200 is not proof the accounts are gone.
const { data: after } = await admin.auth.admin.listUsers({
  page: 1,
  perPage: 200,
});
const remaining = (after?.users ?? []).filter((u) =>
  created.has((u.email ?? "").toLowerCase()),
).length;

if (remaining) {
  console.log(`  ${remaining} test account(s) are still there`);
  failures += 1;
} else {
  console.log("  the project has no test accounts left");
}

if (failures) {
  console.log(`\n  FAILED — ${failures} check(s)\n`);
  process.exit(1);
}

console.log("\n  PASSED\n");
