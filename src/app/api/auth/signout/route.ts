import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * Signs the user out.
 *
 * Signing out has to clear the session cookie, and the cookie is written by
 * the server. Doing it in the browser meant the browser had to hold the
 * session material to do it, which is the thing this whole change removes.
 */
export async function POST() {
  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();

  if (error) {
    return NextResponse.json(
      { error: "Could not sign you out. Please try again." },
      { status: 500 },
    );
  }

  return NextResponse.json({ success: true });
}
