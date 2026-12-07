"use server";

import { createClient } from "@supabase/supabase-js";

function getServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export type DeleteResult =
  | { success: true; deletedAuth: boolean; deletedProfile: boolean; deletedOrgData: string[] }
  | { success: false; error: string };

export async function deletePlatformAccount(userId: string): Promise<DeleteResult> {
  const service = getServiceClient();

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
  const deletedAuth = !deleteAuthError;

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
    deletedAuth,
    deletedProfile: true, // cascaded by FK
    deletedOrgData,
  };
}

export async function suspendPlatformAccount(userId: string, suspend: boolean): Promise<{ success: boolean; error?: string }> {
  const service = getServiceClient();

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