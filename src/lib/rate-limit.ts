/**
 * A small fixed-window rate limiter.
 *
 * The buckets live in this process, so they protect one server instance. That
 * is enough to blunt credential stuffing and OTP hammering from a single
 * source, and it costs no extra service. It is not a distributed limiter: on
 * Vercel each instance keeps its own buckets. Cloudflare Turnstile is the layer
 * that works across instances, because the challenge must be solved before the
 * request is allowed to reach the limiter at all.
 *
 * Every method takes an injected clock so the behaviour can be tested without
 * waiting for real time to pass.
 */

export type RateLimitRule = {
  /** Requests allowed inside the window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
};

export type RateLimitOutcome = {
  allowed: boolean;
  /** Requests still available in this window. */
  remaining: number;
  /** Seconds until the oldest request leaves the window. */
  retryAfterSeconds: number;
  limit: number;
};

export class RateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  /** Checks the bucket without recording anything. */
  check(key: string, rule: RateLimitRule): RateLimitOutcome {
    const now = this.now();
    const hits = this.liveHits(key, now, rule.windowMs);
    if (hits.length >= rule.limit) {
      const oldest = hits[0];
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((oldest + rule.windowMs - now) / 1000),
        ),
        limit: rule.limit,
      };
    }
    return {
      allowed: true,
      remaining: rule.limit - hits.length,
      retryAfterSeconds: 0,
      limit: rule.limit,
    };
  }

  /** Records one request against the bucket. */
  hit(key: string, rule: RateLimitRule): void {
    const now = this.now();
    const hits = this.liveHits(key, now, rule.windowMs);
    hits.push(now);
    this.buckets.set(key, hits);
  }

  /** Checks and records in one step. */
  attempt(key: string, rule: RateLimitRule): RateLimitOutcome {
    const outcome = this.check(key, rule);
    if (!outcome.allowed) return outcome;
    this.hit(key, rule);
    return outcome;
  }

  /** Forgets a bucket, for example after a successful sign-in. */
  reset(key: string): void {
    this.buckets.delete(key);
  }

  /** Drops buckets that can no longer affect a decision. */
  prune(maxAgeMs = 3_600_000): void {
    const now = this.now();
    for (const [key, hits] of this.buckets) {
      const live = hits.filter((time) => now - time < maxAgeMs);
      if (live.length === 0) this.buckets.delete(key);
      else this.buckets.set(key, live);
    }
  }

  private liveHits(key: string, now: number, windowMs: number): number[] {
    const cutoff = now - windowMs;
    const hits = (this.buckets.get(key) ?? []).filter((time) => time > cutoff);
    if (hits.length === 0) this.buckets.delete(key);
    else this.buckets.set(key, hits);
    return hits;
  }
}

/**
 * Limits for the authentication endpoints.
 *
 * Sign-in counts FAILURES only, so a legitimate user who mistypes their
 * password a few times is not locked out by their own typos, while a
 * credential-stuffing run still burns through the budget quickly.
 */
export const AUTH_LIMITS = {
  signinIp: { limit: 20, windowMs: 15 * 60_000 },
  signinAccount: { limit: 8, windowMs: 15 * 60_000 },
  otpRequestIp: { limit: 6, windowMs: 60 * 60_000 },
  otpRequestAccount: { limit: 3, windowMs: 60 * 60_000 },
  otpVerifyIp: { limit: 30, windowMs: 15 * 60_000 },
  otpVerifyAccount: { limit: 10, windowMs: 15 * 60_000 },
  recoverIp: { limit: 10, windowMs: 60 * 60_000 },
} as const satisfies Record<string, RateLimitRule>;

/** The limiter every auth route shares within this process. */
export const authLimiter = new RateLimiter();

/** Best-effort client address for rate-limit keys. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const real = request.headers.get("x-real-ip")?.trim();
  const value = forwarded || real || "unknown";
  return value.slice(0, 120);
}

/** Response headers that tell a client how long to wait. */
export function rateLimitHeaders(outcome: RateLimitOutcome): Record<string, string> {
  return {
    "x-ratelimit-limit": String(outcome.limit),
    "x-ratelimit-remaining": String(outcome.remaining),
    ...(outcome.allowed
      ? {}
      : { "retry-after": String(outcome.retryAfterSeconds) }),
  };
}
