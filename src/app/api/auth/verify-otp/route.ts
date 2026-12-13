import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { verifyTurnstile } from "@/lib/turnstile";
import {
  AUTH_LIMITS,
  accountKey,
  limitHeaders,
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
 * The length of the code Supabase sends.
 *
 * It is not a constant: the project can configure it, and this one issues an
 * eight-digit code. Guessing six would have rejected every code the app
 * actually sent, so the accepted range is deliberately wide — any six to ten
 * digits — and the server remains the only thing that decides whether a code
 * is correct.
 */
const CODE_RE = /^\d{6,10}$/;

/**
 * Exchanges the emailed code for a session.
 *
 * A numeric code of this length has a large enough search space that guessing
 * one is cheap unless the attempts are counted. They are: six tries per
 * address per fifteen minutes, and twenty-four per source address over the
 * same window.
 *
 * The code is verified once and consumed. There is no way to try a second
 * code in the same request, and a wrong code costs the user one of their
 * attempts rather than silently failing.
 */
export async function POST(request: Request) {
  let body: { email?: string; code?: string; turnstileToken?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const email = (body.email ?? "").trim().toLowerCase();
  const code = (body.code ?? "").replace(/\s+/g, "");

  if (!email || !EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (!CODE_RE.test(code)) {
    return NextResponse.json(
      { error: "Enter the code from your email." },
      { status: 400 },
    );
  }

  const ip = await requestIp();

  // The captcha is checked BEFORE the limiter spends its budget, for the same
  // reason as everywhere else: a request that would be refused anyway must
  // not cost a real user their allowance.
  //
  // This route is where a one-time code is brute-forced, so it is also where
  // the captcha earns its keep. The budget behind it is ten tries per
  // address per quarter of an hour; the captcha means an attempt costs
  // nothing to make until a person has solved a challenge.
  const captcha = await verifyTurnstile(body.turnstileToken, "signup", ip);
  if (!captcha.ok) {
    return NextResponse.json({ error: captcha.reason }, { status: 400 });
  }

  const accountOutcome = spendLimit(
    `otp:verify:account:${accountKey(email)}`,
    AUTH_LIMITS.otpVerifyAccount,
  );
  if (!accountOutcome.allowed) {
    return tooManyRequests(
      accountOutcome.retryAfterSeconds,
      AUTH_LIMITS.otpVerifyAccount.limit,
    );
  }

  const ipOutcome = spendLimit(
    `otp:verify:ip:${ip}`,
    AUTH_LIMITS.otpVerifyIp,
  );
  if (!ipOutcome.allowed) {
    return tooManyRequests(
      ipOutcome.retryAfterSeconds,
      AUTH_LIMITS.otpVerifyIp.limit,
    );
  }

  const supabase = await createClient();

  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token: code,
    type: "email",
  });

  if (error || !data.user) {
    return NextResponse.json(
      { error: "That code is not valid or has expired." },
      { status: 400, headers: limitHeaders(ipOutcome) },
    );
  }

  // The one-time code is a way in, so it must honour a suspension just as
  // the password does.
  if (isSuspended(data.user as AuthUserLike)) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: SUSPENDED_MESSAGE },
      { status: 403, headers: limitHeaders(ipOutcome) },
    );
  }

  return NextResponse.json(
    { success: true, email: data.user.email ?? email },
    { headers: limitHeaders(ipOutcome) },
  );
}
