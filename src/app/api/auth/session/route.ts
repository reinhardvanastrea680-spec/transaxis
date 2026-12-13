import { NextResponse } from "next/server";
import { currentUser, readOwnProfile } from "@/lib/auth-server";
import { createClient } from "@/lib/supabase/server";
import {
  isSuspended,
  type AuthUserLike,
} from "@/lib/suspension";

export const runtime = "nodejs";

/**
 * Who is signed in, and what may they see.
 *
 * The navbar and the onboarding page both need this. It used to be read
 * directly from Supabase in the browser; now the browser asks us, which is
 * why it no longer needs the anon key.
 *
 * The role is the caller's own, read from their own profile row. The user id
 * comes from the verified session, never from the request, so this cannot be
 * used to look up anybody else.
 */
export async function GET() {
  const user = await currentUser();

  if (!user) {
    return NextResponse.json(
      { authenticated: false, email: null, role: null, orgId: null },
      { headers: { "cache-control": "no-store" } },
    );
  }

  // A suspension takes effect straight away, not at the next sign-in. A
  // person who was signed in when the suspension was applied must not stay
  // signed in.
  if (isSuspended(user as AuthUserLike)) {
    const supabase = await createClient();
    await supabase.auth.signOut();
    return NextResponse.json(
      { authenticated: false, email: null, role: null, orgId: null },
      { headers: { "cache-control": "no-store" } },
    );
  }

  const profile = await readOwnProfile(user);

  return NextResponse.json(
    {
      authenticated: true,
      email: user.email ?? null,
      role: profile.role,
      orgId: profile.org_id,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
