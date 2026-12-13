"use server";

import { createClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { supabaseUrl } from "@/lib/supabase/server-keys";
import { isPlatformAdmin } from "@/lib/platform-admin";
import {
  clearProfileReferences,
  deleteOrganisationData,
} from "@/lib/platform-admin-delete";

function getServiceClient() {
  const url = supabaseUrl()!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/**
 * Every mutating platform action authenticates the caller and checks the
 * platform allowlist BEFORE the service-role client is created.
 *
 * A server action is a public HTTP endpoint. Without this check, anyone who
 * discovered the action id could delete any account in the database using the
 * service-role key, because the key itself carries no user context.
 */
async function requirePlatformAdmin(): Promise<
  { ok: true; service: ReturnType<typeof getServiceClient> } | { ok: false; error: string }
> {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { ok: false, error: "Not signed in" };

  const allowed = isPlatformAdmin(
    user,
    process.env.PLATFORM_ADMIN_EMAILS,
    process.env.PLATFORM_ADMIN_USER_IDS,
  );
  if (!allowed) return { ok: false, error: "Not authorised" };

  return { ok: true, service: getServiceClient() };
}

export type DeleteResult =
  | {
      success: true;
      deletedAuth: boolean;
      deletedProfile: boolean;
      deletedOrgData: string[];
      /** Set when something could not be removed, so it is never a silent gap. */
      warnings: string[];
    }
  | { success: false; error: string };

export async function deletePlatformAccount(userId: string): Promise<DeleteResult> {
  const auth = await requirePlatformAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  const service = auth.service;

  if (!userId) return { success: false, error: "No user selected" };

  // Check the user exists
  const { data: authUser, error: authError } = await service.auth.admin.getUserById(userId);
  if (authError || !authUser) {
    return { success: false, error: "User not found" };
  }

  const { data: profile } = await service
    .from("profiles")
    .select("org_id, role")
    .eq("id", userId)
    .maybeSingle();

  const orgId = profile?.org_id ?? null;
  const warnings: string[] = [];

  // Whether this account is the last owner decides whether the organisation
  // goes with it. It is asked BEFORE anything is deleted, because deleting
  // the profile removes it from the count.
  let isLastOwner = false;
  if (orgId && profile?.role === "owner") {
    const { data: otherOwners } = await service
      .from("profiles")
      .select("id")
      .eq("org_id", orgId)
      .eq("role", "owner");

    isLastOwner = !otherOwners || otherOwners.length === 0;
  }

  // The organisation and its records go first, while the profile still
  // exists to be referenced.
  //
  // Doing it in this order matters: the profile is pointed at by dispatches,
  // audit logs and stock movements with a plain foreign key, so Postgres
  // refuses to delete the profile while any of those still names it. The
  // organisation's own rows are removed first, which clears most of those
  // references, and the rest are cleared explicitly below.
  const deletedOrgData: string[] = [];
  if (isLastOwner && orgId) {
    const outcome = await deleteOrganisationData(service, orgId);
    deletedOrgData.push(...outcome.cleared);
    warnings.push(...outcome.errors);
  }

  // Clear anything still naming this profile, so the profile can go.
  const references = await clearProfileReferences(service, userId);
  warnings.push(...references.errors);

  // Now the auth user. Deleting it cascades to the profile row.
  const { error: deleteAuthError } = await service.auth.admin.deleteUser(userId);
  if (deleteAuthError) {
    return {
      success: false,
      error: `The account could not be deleted: ${deleteAuthError.message}`,
    };
  }

  return {
    success: true,
    deletedAuth: true,
    deletedProfile: true, // cascaded by FK
    deletedOrgData,
    warnings,
  };
}

export async function suspendPlatformAccount(userId: string, suspend: boolean): Promise<{ success: boolean; error?: string }> {
  const auth = await requirePlatformAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  const service = auth.service;

  if (!userId) return { success: false, error: "No user selected" };

  // For now, implement as a flag in user_metadata
  const { data } = await service.auth.admin.getUserById(userId);
  const user = data.user;
  if (!user) return { success: false, error: "User not found" };

  const { error } = await service.auth.admin.updateUserById(userId, {
    user_metadata: {
      ...(user.user_metadata ?? {}),
      suspended: suspend,
    },
  });

  if (error) return { success: false, error: error.message };
  return { success: true };
}