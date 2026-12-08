import type { Metadata } from "next";
import { LoginForm } from "./login-form";
import { googleErrorMessage } from "@/lib/google-oauth";
import { turnstileSiteKey } from "@/lib/turnstile";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your Transaxis workspace.",
};

type SearchParams = Promise<{
  mode?: string | string[];
  next?: string | string[];
  error?: string | string[];
}>;

function first(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/**
 * The login page is a server component so the Turnstile site key can be read
 * here and handed to the form, and so the "Supabase is not configured" state
 * can be decided without shipping any credential to the browser.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  if (!isSupabaseConfigured()) {
    return (
      <main className="flex min-h-[calc(100vh-4rem)] items-center justify-center px-6 py-12">
        <div className="w-full max-w-md rounded-card border border-warn/30 bg-warn-soft p-8 text-center">
          <h1 className="text-xl font-semibold tracking-[-0.01em] text-ink">
            Setup required
          </h1>
          <p className="mt-2 text-sm text-ink-muted">
            Supabase is not configured. Copy <code>.env.local.example</code> to{" "}
            <code>.env.local</code>, fill in your Supabase URL and anon key, and
            restart the dev server.
          </p>
        </div>
      </main>
    );
  }

  const params = await searchParams;

  return (
    <LoginForm
      siteKey={turnstileSiteKey()}
      initialMode={first(params.mode) === "signup" ? "signup" : "signin"}
      next={first(params.next)}
      error={googleErrorMessage(first(params.error))}
    />
  );
}

