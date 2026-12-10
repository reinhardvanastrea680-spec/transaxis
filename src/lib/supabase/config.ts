import { supabaseAnonKey, supabaseUrl } from "./server-keys";

/**
 * Whether Supabase is configured on the server.
 *
 * This is a server-side check. It used to read the *public* anon key
 * variable, which meant the key was inlined into every client bundle that
 * imported this module. It now reads the server-only variable, so the answer
 * is decided on the server and the browser never learns anything about the
 * key.
 */
export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl() && supabaseAnonKey());
}
