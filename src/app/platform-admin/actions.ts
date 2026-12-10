"use server";

import { createClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { supabaseUrl } from "@/lib/supabase/server-keys";
import { isPlatformAdmin } from "@/lib/platform-admin";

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
  | { success: true; deletedAuth: boolean; deletedProfile: boolean; deletedOrgData: string[] }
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

  // Delete auth user (this cascades to profiles via FK)
  const { error: deleteAuthError } = await service.auth.admin.deleteUser(userId);
  if (deleteAuthError) {
    return { success: false, error: deleteAuthError.message };
  }

  // Clean up organisation data if this was the last owner
  const deletedOrgData: string[] = [];
  if (orgId && profile?.role === "owner") {
    const { data: otherOwners } = await service
      .from("profiles")
      .select("id")
      .eq("org_id", orgId)
      .eq("role", "owner");

    if (!otherOwners || otherOwners.length === 0) {
      // Last owner - delete the organisation and its data
      const tables = [
        "dispatch_pods",
        "dispatch_items",
        "dispatches",
        "stock_movements",
        "products",
        "warehouses",
        "audit_logs",
        "organizations",
      ];

      for (const table of tables) {
        const { error } = await service
          .from(table)
          .delete()
          .eq("org_id", orgId);
        if (!error) deletedOrgData.push(table);
      }
    }
  }

  return {
    success: true,
    deletedAuth: true,
    deletedProfile: true, // cascaded by FK
    deletedOrgData,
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