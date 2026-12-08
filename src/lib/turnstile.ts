/**
 * Cloudflare Turnstile verification.
 *
 * The browser proves it is a person; this module checks that proof with
 * Cloudflare before an authentication request is allowed to do any work.
 * The secret key never leaves the server, and a missing token is treated as a
 * failure rather than as "no captcha configured, carry on".
 */

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type TurnstileOutcome = {
  ok: boolean;
  reason?: string;
};

/** The public site key. Safe to send to the browser. */
export function turnstileSiteKey(): string | null {
  const value = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
  return value ? value : null;
}

/**
 * Whether a challenge must be solved.
 *
 * Required in production so a missing key fails loudly instead of silently
 * removing the protection. In development it is optional so the app still
 * runs before anyone has created a Turnstile widget.
 */
export function isTurnstileRequired(): boolean {
  if (process.env.TURNSTILE_REQUIRED === "true") return true;
  if (process.env.TURNSTILE_REQUIRED === "false") return false;
  return process.env.NODE_ENV === "production";
}

/** Hostnames the challenge is allowed to have been solved on. */
function allowedHostnames(): Set<string> {
  return new Set(
    (process.env.TURNSTILE_ALLOWED_HOSTNAMES ?? "")
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * Verifies a challenge token with Cloudflare.
 *
 * The action is checked as well as the token, so a token solved on the sign-up
 * widget cannot be replayed against the sign-in endpoint.
 */
export async function verifyTurnstile(
  token: string | null | undefined,
  action: string,
  remoteIp?: string | null,
): Promise<TurnstileOutcome> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();

  if (!secret) {
    if (isTurnstileRequired()) {
      return { ok: false, reason: "Captcha is not configured on this server." };
    }
    // Not required and not configured: local development continues.
    return { ok: true };
  }

  if (!token) {
    return { ok: false, reason: "Please complete the captcha." };
  }

  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        secret,
        response: token,
        ...(remoteIp ? { remoteip: remoteIp } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      return { ok: false, reason: "Captcha check failed. Please try again." };
    }

    const result = (await response.json()) as {
      success?: boolean;
      action?: string;
      hostname?: string;
      "error-codes"?: string[];
    };

    if (!result.success) {
      const codes = result["error-codes"] ?? [];
      return {
        ok: false,
        reason: codes.includes("timeout-or-duplicate")
          ? "That captcha expired. Please try again."
          : "Captcha check failed. Please try again.",
      };
    }

    if (result.action && result.action !== action) {
      return { ok: false, reason: "Captcha check failed. Please try again." };
    }

    const allowed = allowedHostnames();
    if (allowed.size > 0) {
      const hostname = result.hostname?.toLowerCase() ?? "";
      if (!allowed.has(hostname)) {
        return { ok: false, reason: "Captcha check failed. Please try again." };
      }
    }

    return { ok: true };
  } catch {
    return { ok: false, reason: "Captcha check failed. Please try again." };
  }
}
