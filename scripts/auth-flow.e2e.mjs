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

/** Cloudflare's documented always-pass token, valid only with a test key. */
const CAPTCHA = "XXXX.DUMMY.TOKEN.XXXX";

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

console.log(`\n  account creation against ${app}\n`);

// --- 1. The code path ----------------------------------------------------

const otpRes = await fetch(`${app}/api/auth/otp`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, turnstileToken: CAPTCHA }),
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
  body: JSON.stringify({ email, code, turnstileToken: CAPTCHA }),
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
  body: JSON.stringify({ email, code: "000000", turnstileToken: CAPTCHA }),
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
await fetch(`${app}/api/auth/otp`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: linkEmail, turnstileToken: CAPTCHA }),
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

const noCaptcha = await fetch(`${app}/api/auth/otp`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: `${email}-nocaptcha` }),
});
check(
  "a request without a captcha is refused",
  noCaptcha.status === 400,
  `status ${noCaptcha.status}`,
);

// And the verification route is captcha-gated too, because that is where a
// one-time code would be brute-forced.
const noCaptchaVerify = await fetch(`${app}/api/auth/verify-otp`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email, code: "12345678" }),
});
check(
  "verifying a code without a captcha is refused",
  noCaptchaVerify.status === 400,
  `status ${noCaptchaVerify.status}`,
);

if (failures) {
  console.log(`\n  FAILED — ${failures} check(s)\n`);
  process.exit(1);
}

console.log("\n  PASSED\n");
