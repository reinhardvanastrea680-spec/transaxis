import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  AUTH_LIMITS,
  limitHeaders,
  requestIp,
  spendLimit,
  tooManyRequests,
} from "@/lib/auth-server";

export const runtime = "nodejs";

/**
 * Turns a recovery link's tokens into a session.
 *
 * Supabase can deliver a password-recovery link as a URL *fragment*
 * (`#access_token=…`). A fragment never reaches a server, so the browser
 * used to exchange it itself with the anon key in hand.
 *
 * Now the browser reads the fragment and posts the tokens here, and the
 * server does the exchange. The tokens are one-time and already in the
 * user's possession, so this does not widen who can recover an account — it
 * only moves the exchange to the side that holds the key.
 */
export async function POST(request: Request) {
  let body: { accessToken?: string; refreshToken?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const accessToken = body.accessToken ?? "";
  const refreshToken = body.refreshToken ?? "";

  if (!accessToken || !refreshToken) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const ip = await requestIp();

  const outcome = spendLimit(
    `recover:ip:${ip}`,
    AUTH_LIMITS.recoverIp,
  );
  if (!outcome.allowed) {
    return tooManyRequests(
        outcome.retryAfterSeconds,
        AUTH_LIMITS.recoverIp.limit,
      );
  }

  const supabase = await createClient();

  const { error } = await supabase.auth.setSession({
    access_token: accessToken,
    refresh_token: refreshToken,
  });

  if (error) {
    // Leave it to the page: its own "link no longer valid" panel explains
    // what happened and offers a new link.
    return NextResponse.json(
      { error: "This reset link is no longer valid." },
      { status: 400, headers: limitHeaders(outcome) },
    );
  }

  return NextResponse.json(
    { success: true },
    { headers: limitHeaders(outcome) },
  );
}
