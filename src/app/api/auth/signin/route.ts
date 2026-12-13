import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { verifyTurnstile } from "@/lib/turnstile";
import {
  AUTH_LIMITS,
  accountKey,
  checkLimit,
  currentUser,
  limitHeaders,
  recordFailure,
  requestIp,
  spendLimit,
  tooManyRequests,
} from "@/lib/auth-server";
import {
  isSuspended,
  SUSPENDED_MESSAGE,
  type AuthUserLike,
} from "@/lib/suspension";

export const runtime = "nodejs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Password sign-in.
 *
 * The browser used to call Supabase directly for this. It now calls us, so
 * three things can happen here that could not happen in the browser:
 *
 *   1. the failure is counted against a per-account budget, which is what
 *      stops credential stuffing against one account;
 *   2. the captcha is verified before the password is ever checked;
 *   3. the anon key stays on the server.
 *
 * The session is written to cookies by the server client, so the browser
 * receives an HttpOnly session cookie rather than a token it can read.
 */
export async function POST(request: Request) {
  let body: { email?: string; password?: string; turnstileToken?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const email = (body.email ?? "").trim().toLowerCase();
  const password = body.password ?? "";

  if (!email || !EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!password) {
    return NextResponse.json(
      { error: "Enter your password." },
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
  const captcha = await verifyTurnstile(body.turnstileToken, "login", ip);
  if (!captcha.ok) {
    return NextResponse.json({ error: captcha.reason }, { status: 400 });
  }

  // The IP budget counts every attempt, because a spray across many
  // accounts looks innocent per account but is obvious per address.
  const ipOutcome = spendLimit(`signin:ip:${ip}`, AUTH_LIMITS.signinIp);
  if (!ipOutcome.allowed) {
    return tooManyRequests(
      ipOutcome.retryAfterSeconds,
      AUTH_LIMITS.signinIp.limit,
    );
  }

  // The account budget counts failures only.
  const accountOutcome = checkLimit(
    `signin:account:${accountKey(email)}`,
    AUTH_LIMITS.signinAccount,
  );
  if (!accountOutcome.allowed) {
    return tooManyRequests(
      accountOutcome.retryAfterSeconds,
      AUTH_LIMITS.signinAccount.limit,
    );
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    recordFailure(
      `signin:account:${accountKey(email)}`,
      AUTH_LIMITS.signinAccount,
    );
    // Deliberately vague: telling the caller whether the address exists would
    // turn this form into an account-enumeration oracle.
    return NextResponse.json(
      { error: "Incorrect email or password." },
      { status: 401, headers: limitHeaders(ipOutcome) },
    );
  }

  // A successful sign-in clears the account's failure budget, so a user who
  // fumbled a few times is not still on a timer afterwards.
  const { authLimiter } = await import("@/lib/rate-limit");
  authLimiter.reset(`signin:account:${accountKey(email)}`);

  const user = await currentUser();

  // A suspended account must not get a session, even though the password was
  // right. The session is cleared here so the cookie the sign-in just set
  // does not survive the refusal.
  if (isSuspended(user as AuthUserLike)) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: SUSPENDED_MESSAGE },
      { status: 403, headers: limitHeaders(ipOutcome) },
    );
  }

  return NextResponse.json(
    { success: true, email: user?.email ?? email },
    { headers: limitHeaders(ipOutcome) },
  );
}
