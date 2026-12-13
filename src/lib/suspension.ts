import "server-only";

/**
 * The server-side entry point for the suspension check.
 *
 * The logic itself lives in `suspension-check.ts`, which has no server-only
 * guard so it can be tested directly. This module adds the guard, so the
 * check cannot be pulled into a client bundle by accident.
 */
export {
  isSuspended,
  SUSPENDED_MESSAGE,
  type AuthUserLike,
} from "./suspension-check";
