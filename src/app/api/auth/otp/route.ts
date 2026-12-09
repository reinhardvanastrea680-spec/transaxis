import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSiteUrl } from "@/lib/supabase/site-url";
import { verifyTurnstile } from "@/lib/turnstile";
import {
  AUTH_LIMITS,
  accountKey,
  limitHeaders,
  requestIp,
  spendLimit,
  tooManyRequests,
} from "@/lib/auth-server";

export const runtime = "nodejs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Sends a one-time code for account creation.
 *
 * The user enters their email, gets a code by email, and types it
 * back. The code is the proof of account ownership — no password is set at
 * sign-up, so there is no password to phish, reuse, or leak from a breach
 * elsewhere. It also means the address is verified before the account exists,
 * which is what stops throwaway sign-ups.
 *
 * `shouldCreateUser: true` is what makes this the signup path. The same
 * Supabase call with `false` is a passwordless sign-in for an existing
 * account, and this route deliberately does not expose that.
 */
export async function POST(request: Request) {
  let body: { email?: string; turnstileToken?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const email = (body.email ?? "").trim().toLowerCase();

  if (!email || !EMAIL_RE.test(email)) {
    return NextResponse.json(
      { error: "Enter a valid email address." },
      { status: 400 },
    );
  }

  const ip = await requestIp();

  // The captcha is checked BEFORE the limiter spends its budget.
  //
  // A budget spent on a request that was going to be refused anyway is a
  // budget an attacker can burn for free: a bot that cannot solve the
  // challenge would still use up the allowance, and every real user behind
  // the same address would be locked out. Solving the challenge is the
  // proof that the request is worth counting.
  const captcha = await verifyTurnstile(body.turnstileToken, "signup", ip);
  if (!captcha.ok) {
    return NextResponse.json({ error: captcha.reason }, { status: 400 });
  }

  // Two budgets: one per address, one per source. A script that walks a list
  // of addresses trips the address budget; a script that hammers one address
  // from many places trips the IP budget.
  const accountOutcome = spendLimit(
    `otp:account:${accountKey(email)}`,
    AUTH_LIMITS.otpRequestAccount,
  );
  if (!accountOutcome.allowed) {
    return tooManyRequests(
      accountOutcome.retryAfterSeconds,
      AUTH_LIMITS.otpRequestAccount.limit,
    );
  }

  const ipOutcome = spendLimit(
    `otp:ip:${ip}`,
    AUTH_LIMITS.otpRequestIp,
  );
  if (!ipOutcome.allowed) {
    return tooManyRequests(
      ipOutcome.retryAfterSeconds,
      AUTH_LIMITS.otpRequestIp.limit,
    );
  }

  const supabase = await createClient();

  // Which template Supabase sends depends on the state of the address: an
  // address that has already confirmed its email gets the "Magic link or OTP"
  // template, while a new or unconfirmed address gets the "Confirm sign up"
  // template, because this call also creates the account. Both carry
  // `{{ .Token }}` — the numeric code the user types back. See
  // scripts/build-email-templates.mjs.
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: `${getSiteUrl() ?? ""}/auth/callback?next=/onboarding`,
    },
  });

  if (error) {
    // A failed send is almost always Supabase's own rate limit or a mail
    // configuration problem. Either way the user needs to know it did not
    // go out, so say that rather than showing a generic failure.
    const message = /rate limit|too many|security/i.test(error.message)
      ? "Too many codes requested. Please wait a few minutes and try again."
      : "We could not send the code just now. Please try again shortly.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  return NextResponse.json(
    {
      success: true,
      message: `We sent a sign-in code to ${email}. It expires shortly.`,
    },
    { headers: limitHeaders(ipOutcome) },
  );
}
