/**
 * The suspension check.
 *
 * The admin platform can suspend an account. The UI says the account "will
 * not be able to sign in until an administrator lifts the suspension", so
 * that has to be true — otherwise the admin surface makes a promise the
 * application does not keep.
 *
 * A suspension is recorded as `suspended = true` in the auth user's
 * metadata. It is checked at every way into the application:
 *
 *   - password sign-in;
 *   - the one-time code;
 *   - the emailed magic link;
 *   - the Google sign-in;
 *   - the session check, so a suspension takes effect immediately rather than
 *     at the next sign-in.
 *
 * The check is deliberately quiet to the visitor — it says the account is
 * not available, not why. Saying "this account is suspended" would confirm
 * the address exists, which turns the form into an account-enumeration
 * oracle, and it would tell a suspended user who to ask.
 *
 * This file holds only the logic, with no server-only guard, so it can be
 * tested directly. The guard lives on `src/lib/suspension.ts`, which
 * re-exports it for the server.
 */

const SUSPENDED = "suspended";

export type AuthUserLike = {
  id?: string;
  email?: string;
  user_metadata?: Record<string, unknown> | null;
  app_metadata?: Record<string, unknown> | null;
} | null;

/**
 * Whether an auth user is suspended.
 *
 * The flag is read from BOTH metadata buckets, and that is not belt and
 * braces. The admin surface writes it to `user_metadata`, while
 * `app_metadata` always exists (it carries the provider), so reading
 * `app_metadata ?? user_metadata` would never reach the flag and a
 * suspension would silently do nothing. Reading both means whichever bucket
 * holds the flag is honoured.
 */
export function isSuspended(user: AuthUserLike): boolean {
  if (!user) return false;
  return (
    user.app_metadata?.[SUSPENDED] === true ||
    user.user_metadata?.[SUSPENDED] === true
  );
}

/**
 * The message shown to a suspended person.
 *
 * The same wording is used everywhere, so the application does not leak
 * which part of the flow noticed the suspension.
 */
export const SUSPENDED_MESSAGE =
  "This account is not available. Please contact support.";
