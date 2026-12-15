"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Boxes, Globe, MailCheck } from "lucide-react";
import { safeAuthRedirect } from "@/lib/auth-redirect";
import { Turnstile } from "@/components/turnstile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Reveal } from "@/components/ui/reveal";

type Mode = "signin" | "signup";

/**
 * The label above the captcha.
 *
 * The widget is a small grey box. Without a word of explanation it reads as
 * a broken control rather than a check that is being made, and a visitor
 * waits for something to happen that never looks like it will.
 */
function CaptchaLabel() {
  return (
    <p className="text-xs text-ink-muted">
      Checking that you are human. This is automatic — there is nothing to
      click.
    </p>
  );
}

/**
 * Sign-in and account creation.
 *
 * Everything here goes through our own routes rather than to Supabase
 * directly, which is why the browser no longer carries the anon key. The
 * three-step account creation is:
 *
 *   1. the address is entered and a code is requested;
 *   2. the code arrives by email;
 *   3. the code is typed back and exchanged for a session.
 *
 * There is no password to choose, so there is no password to reuse from
 * another site, phish, or leak in a breach elsewhere.
 */
export function LoginForm({
  siteKey,
  initialMode,
  next,
  error: initialError,
}: {
  siteKey: string | null;
  initialMode: Mode;
  next: string | null;
  error: string | null;
}) {
  const router = useRouter();
  const destination = safeAuthRedirect(next);

  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [stage, setStage] = useState<"credentials" | "code">("credentials");
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);

  async function postJson(url: string, body: unknown) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

    const data = (await response.json().catch(() => ({}))) as {
      error?: string;
      success?: boolean;
      message?: string;
    };

    return { ok: response.ok, status: response.status, data };
  }

  /** Password sign-in. */
  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);

    const result = await postJson("/api/auth/signin", {
      email,
      password,
      turnstileToken: token,
    });

    setLoading(false);

    if (!result.ok) {
      setError(result.data.error ?? "Could not sign you in. Please try again.");
      // The captcha is single-use, so a failed attempt needs a fresh one.
      setToken(null);
      return;
    }

    router.push(destination);
    router.refresh();
  }

  /** Step one of account creation: ask for the code. */
  async function handleRequestCode(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);

    const result = await postJson("/api/auth/otp", {
      email,
      turnstileToken: token,
    });

    setLoading(false);

    if (!result.ok) {
      setError(result.data.error ?? "Could not send the code. Please try again.");
      setToken(null);
      return;
    }

    setStage("code");
    setNotice(
      result.data.message ??
        `We sent a sign-in code to ${email}. It expires shortly.`,
    );
  }

  /** Step two of account creation: exchange the code for a session. */
  async function handleVerifyCode(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const result = await postJson("/api/auth/verify-otp", {
      email,
      code,
      turnstileToken: token,
    });

    setLoading(false);

    if (!result.ok) {
      setError(result.data.error ?? "That code is not valid or has expired.");
      // The captcha is single-use, so a refused attempt needs a fresh one.
      setToken(null);
      return;
    }

    router.push("/onboarding");
    router.refresh();
  }

  function switchMode(nextMode: Mode) {
    setMode(nextMode);
    setError(null);
    setNotice(null);
    setStage("credentials");
    setCode("");
    setToken(null);
  }

  return (
    <main className="page-height page-centre page-tight px-5 py-12 sm:px-6">
      <div className="w-full max-w-md">
        <Reveal className="page-tight-heading mb-8 text-center">
          <span className="mx-auto flex size-11 items-center justify-center rounded-control bg-brand text-white">
            {mode === "signin" ? (
              <Boxes size={20} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <MailCheck size={20} strokeWidth={1.75} aria-hidden="true" />
            )}
          </span>
          <h1 className="page-tight-title mt-5 text-2xl font-semibold tracking-[-0.02em] text-ink">
            {mode === "signin" ? "Welcome back" : "Create your account"}
          </h1>
          <p className="mt-2 text-sm text-ink-muted">
            {mode === "signin"
              ? "Sign in to your Transaxis workspace"
              : "No password needed — we'll email you a code"}
          </p>
        </Reveal>

        <Reveal delay={0.06}>
          <div className="rounded-card border border-line bg-surface p-6 shadow-sm ring-1 ring-black/[0.02] sm:p-8">
            {mode === "signin" ? (
              <form onSubmit={handleSignIn} className="space-y-5">
                <Input
                  label="Email address"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                />

                <div>
                  <Input
                    label="Password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                  />
                  <div className="mt-1.5 flex justify-end">
                    <Link
                      href="/forgot-password"
                      className="text-xs font-medium text-brand transition-colors hover:text-brand-hover"
                    >
                      Forgot password?
                    </Link>
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-control border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger"
                  >
                    {error}
                  </div>
                )}

                <CaptchaLabel />
                <Turnstile
                  id="signin"
                  siteKey={siteKey}
                  action="login"
                  onToken={setToken}
                />

                <Button
                  type="submit"
                  size="lg"
                  loading={loading}
                  className="w-full"
                >
                  Sign in
                </Button>
              </form>
            ) : stage === "credentials" ? (
              <form onSubmit={handleRequestCode} className="space-y-5">
                <Input
                  label="Email address"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                />

                <p className="text-sm leading-6 text-ink-muted">
                  We will email you a code. Use it to confirm your
                  address and finish setting up your account — there is no
                  password to remember.
                </p>

                {error && (
                  <div
                    role="alert"
                    className="rounded-control border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger"
                  >
                    {error}
                  </div>
                )}

                <CaptchaLabel />
                <Turnstile
                  id="signup-request"
                  siteKey={siteKey}
                  action="signup"
                  onToken={setToken}
                />

                <Button
                  type="submit"
                  size="lg"
                  loading={loading}
                  className="w-full"
                >
                  Send my code
                </Button>
              </form>
            ) : (
              <form onSubmit={handleVerifyCode} className="space-y-5">
                <p className="text-sm leading-6 text-ink-muted">
                  Enter the code we sent to{" "}
                  <span className="font-medium text-ink">{email}</span>.
                </p>

                <Input
                  label="Sign-in code"
                  type="text"
                  required
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={10}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="123456"
                  className="text-center font-mono text-lg tracking-[0.3em]"
                />

                {error && (
                  <div
                    role="alert"
                    className="rounded-control border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger"
                  >
                    {error}
                  </div>
                )}
                {notice && (
                  <div className="rounded-control border border-brand/20 bg-brand-soft px-3.5 py-2.5 text-sm text-brand-ink">
                    {notice}
                  </div>
                )}

                {/* A fresh captcha for this step: the one solved to request
                    the code was spent by that request, and the token only
                    works once. */}
                <CaptchaLabel />
                <Turnstile
                  id="signup-confirm"
                  siteKey={siteKey}
                  action="signup"
                  onToken={setToken}
                />

                <Button
                  type="submit"
                  size="lg"
                  loading={loading}
                  className="w-full"
                >
                  Confirm my account
                </Button>

                <button
                  type="button"
                  onClick={() => {
                    setStage("credentials");
                    setCode("");
                    setNotice(null);
                    setError(null);
                  }}
                  className="w-full text-center text-xs font-medium text-brand transition-colors hover:text-brand-hover"
                >
                  Use a different email
                </button>
              </form>
            )}

            {mode === "signin" && (
              <>
                <div className="my-6 flex items-center gap-3">
                  <span className="h-px flex-1 bg-line" />
                  <span className="text-xs text-ink-faint">or</span>
                  <span className="h-px flex-1 bg-line" />
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="w-full"
                  onClick={() => {
                    setError(null);
                    setLoading(true);
                    // Our own route, so Google's consent sheet names
                    // transaxis.com.ng instead of the Supabase project URL.
                    // It falls back to Supabase's hosted flow if the Google
                    // client credentials are not configured.
                    window.location.assign(
                      new URL(
                        `/api/auth/google/start?next=${encodeURIComponent(destination)}`,
                        window.location.origin,
                      ).toString(),
                    );
                  }}
                  disabled={loading}
                >
                  <Globe size={16} aria-hidden="true" />
                  Continue with Google
                </Button>
              </>
            )}

            <p className="mt-6 text-center text-sm text-ink-muted">
              {mode === "signin" ? "New here?" : "Already have an account?"}{" "}
              <button
                type="button"
                onClick={() => switchMode(mode === "signin" ? "signup" : "signin")}
                className="font-medium text-brand transition-colors hover:text-brand-hover"
              >
                {mode === "signin" ? "Create an account" : "Sign in"}
              </button>
            </p>
          </div>
        </Reveal>

        <p className="mt-8 text-center text-xs text-ink-faint">
          By continuing, you agree to our Terms of Service and Privacy Policy.
        </p>
      </div>
    </main>
  );
}
