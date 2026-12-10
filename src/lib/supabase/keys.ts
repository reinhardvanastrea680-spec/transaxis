/**
 * Where the Supabase credentials come from.
 *
 * SERVER ONLY in practice — every caller is a server module — but this file
 * deliberately carries no `import "server-only"` guard, because a plain Node
 * script has to be able to read it. The `server-only` package throws when it
 * is imported outside a React server context, which would break the test
 * scripts that import the modules below.
 *
 * The guard lives in `src/lib/supabase/server.ts` and in every module that
 * imports from here in the app, so a client component still cannot reach
 * these values.
 *
 * The anon key used to be a `NEXT_PUBLIC_` variable, which Next.js inlines
 * into every client bundle at build time. That is the definition of a public
 * key: it ships to every visitor whether they need it or not.
 *
 * The browser no longer talks to Supabase at all. Sign-in, sign-up, session
 * reads, sign-out, password recovery and photo uploads all go through our own
 * server routes, so the browser never needs the key and the key never needs to
 * be public.
 *
 * `SUPABASE_ANON_KEY` is the name to use. The `NEXT_PUBLIC_` fallback exists
 * for one transition only, so an existing deployment keeps working until the
 * old variable is removed. It is safe to keep as a fallback precisely because
 * no client-reachable module can reach this file.
 */

export function supabaseUrl(): string | undefined {
  return process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
}

export function supabaseAnonKey(): string | undefined {
  return process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
}
