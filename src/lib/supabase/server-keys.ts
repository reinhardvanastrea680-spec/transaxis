import "server-only";

/**
 * The server-only gate for the Supabase credentials.
 *
 * Importing this module means the values are being read on the server.
 * `import "server-only"` makes the build fail if a client component ever
 * reaches it, which is what stops the anon key from being inlined into a
 * browser bundle.
 *
 * The functions themselves live in `keys.ts`, without the guard, because a
 * plain Node script has to be able to read them — the `server-only` package
 * throws outside a React server context.
 */

export { supabaseUrl, supabaseAnonKey } from "./keys";
