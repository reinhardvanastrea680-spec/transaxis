/**
 * Shared helpers for the authentication routes.
 *
 * Everything the browser used to do against Supabase directly now happens
 * here, on the server, so the anon key never has to be public.
 */

import { createClient, type User } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { supabaseUrl } from "@/lib/supabase/keys";
import {
  AUTH_LIMITS,
  authLimiter,
  rateLimitHeaders,
  type RateLimitRule,
} from "@/lib/rate-limit";

/**
 * A service-role client, used only to read the caller's OWN profile row.
 *
 * RLS on `profiles` is scoped to an organisation, so a user who has not
 * finished onboarding cannot read their own row through the ordinary client.
 * That is correct for the data, but the navbar needs to know a signed-in
 * person's role regardless of whether they belong to an organisation yet.
 *
 * The user id comes from the verified session, never from the request body,
 * so this cannot be used to read anybody else's profile.
 */
export function getServiceClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return null;

  return createClient(supabaseUrl()!, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export type CallerProfile = {
  role: string | null;
  org_id: string | null;
};

/** The signed-in caller's own profile, or nulls when there is no profile yet. */
export async function readOwnProfile(user: User): Promise<CallerProfile> {
  const service = getServiceClient();

  if (service) {
    const { data } = await service
      .from("profiles")
      .select("role, org_id")
      .eq("id", user.id)
      .maybeSingle();
    return { role: data?.role ?? null, org_id: data?.org_id ?? null };
  }

  // No service key: fall back to the caller's own session, which is enough
  // for anyone who already belongs to an organisation.
  const supabase = await createServerClient();
  const { data } = await supabase
    .from("profiles")
    .select("role, org_id")
    .eq("id", user.id)
    .maybeSingle();
  return { role: data?.role ?? null, org_id: data?.org_id ?? null };
}

/** The current session's user, verified against Supabase. Null when signed out. */
export async function currentUser(): Promise<User | null> {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ?? null;
}

/** The caller's address, for rate-limit keys. */
export async function requestIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const real = h.get("x-real-ip")?.trim();
  return (forwarded || real || "unknown").slice(0, 120);
}

/** A rate-limit key that cannot collide across two different callers. */
export function accountKey(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Checks a bucket without spending it.
 *
 * Used for the per-account buckets, which count FAILURES only. A legitimate
 * user who mistypes their password a few times should not be locked out by
 * their own typos, but a credential-stuffing run still burns through the
 * budget quickly.
 */
export function checkLimit(key: string, rule: RateLimitRule) {
  return authLimiter.check(key, rule);
}

/** Records a failure against a bucket. */
export function recordFailure(key: string, rule: RateLimitRule) {
  authLimiter.hit(key, rule);
}

/** Checks and spends a bucket in one step. */
export function spendLimit(key: string, rule: RateLimitRule) {
  return authLimiter.attempt(key, rule);
}

/**
 * The standard 429 response, with the retry hint in the headers.
 *
 * The budget that was hit is passed in rather than reported as zero: a
 * client that reads `x-ratelimit-limit` needs to know the size of the
 * window it is being held back for, and zero would say the budget was
 * nothing rather than exhausted.
 */
export function tooManyRequests(
  retryAfterSeconds: number,
  limit: number,
) {
  const outcome = {
    allowed: false,
    remaining: 0,
    retryAfterSeconds,
    limit,
  };
  return Response.json(
    {
      error:
        "Too many attempts. Please wait a few minutes and try again.",
    },
    {
      status: 429,
      headers: {
        ...rateLimitHeaders(outcome),
        // A cached 429 would keep refusing the user after the window opens.
        "cache-control": "no-store",
      },
    },
  );
}

/** The rate-limit headers for an allowed request, so clients can back off early. */
export function limitHeaders(
  outcome: ReturnType<typeof spendLimit>,
): Record<string, string> {
  return rateLimitHeaders(outcome);
}

/** Re-exported so route files do not need a second import. */
export { AUTH_LIMITS };
