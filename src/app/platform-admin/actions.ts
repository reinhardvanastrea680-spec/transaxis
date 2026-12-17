"use server";

import { createClient } from "@supabase/supabase-js";
import { createClient as createServerClient } from "@/lib/supabase/server";
import { supabaseUrl } from "@/lib/supabase/server-keys";
import { isPlatformAdmin } from "@/lib/platform-admin";
import {
  clearProfileReferences,
  deleteOrganisationData,
  planOrganisationDelete,
  readOrganisationMembers,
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
      /** The other member accounts that went with the organisation. */
      removedMembers: number;
      /** The member accounts that were kept and detached. */
      keptMembers: number;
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
  //
  // The OTHER members matter too. Deleting the organisation row cascades to
  // every member's profile row, so their accounts would survive with no
  // profile, no organisation and no role. The ones who administer the
  // platform are detached before the row goes, so they are not affected;
  // the rest have their accounts deleted along with the organisation.
  const deletedOrgData: string[] = [];
  let removedMembers = 0;
  let keptMembers = 0;

  if (isLastOwner && orgId) {
    const memberRows = await readOrganisationMembers(service, orgId);
    const plan = planOrganisationDelete(
      memberRows,
      process.env.PLATFORM_ADMIN_EMAILS,
      process.env.PLATFORM_ADMIN_USER_IDS,
    );

    // The member being deleted is handled by this action itself, so it is
    // not counted twice.
    const otherMembers = plan.removed.filter((id) => id !== userId);
    const protectedMembers = plan.protected.filter((id) => id !== userId);

    const outcome = await deleteOrganisationData(service, orgId, protectedMembers);
    deletedOrgData.push(...outcome.cleared);
    warnings.push(...outcome.errors);
    keptMembers = protectedMembers.length;

    for (const memberId of otherMembers) {
      const references = await clearProfileReferences(service, memberId);
      warnings.push(...references.errors);

      const { error } = await service.auth.admin.deleteUser(memberId);
      if (error) {
        warnings.push(`account ${memberId}: ${error.message}`);
        continue;
      }
      removedMembers += 1;
    }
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
    removedMembers,
    keptMembers,
    warnings,
  };
}

/**
 * What deleting an organisation would do, shown before the administrator
 * commits to it.
 *
 * The organisation row cascades to its members' profile rows, so a delete
 * that is not planned leaves accounts behind that can sign in but have no
 * organisation and no role. The administrator is shown the member list and
 * what happens to each one, so the choice is informed.
 */
export type OrganisationDeletePreview = {
  success: true;
  orgId: string;
  orgName: string;
  members: Array<{
    id: string;
    email: string | null;
    name: string | null;
    role: string | null;
    isPlatformAdmin: boolean;
  }>;
  /** The members whose account would be deleted. */
  removedCount: number;
  /** The members whose account is kept. */
  keptCount: number;
} | { success: false; error: string };

export async function previewOrganisationDelete(
  orgId: string,
): Promise<OrganisationDeletePreview> {
  const auth = await requirePlatformAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  const service = auth.service;

  if (!orgId) return { success: false, error: "No organisation selected" };

  const { data: org } = await service
    .from("organizations")
    .select("id, name")
    .eq("id", orgId)
    .maybeSingle();

  if (!org) return { success: false, error: "Organisation not found" };

  const memberRows = await readOrganisationMembers(service, orgId);
  const plan = planOrganisationDelete(
    memberRows,
    process.env.PLATFORM_ADMIN_EMAILS,
    process.env.PLATFORM_ADMIN_USER_IDS,
  );

  return {
    success: true,
    orgId,
    orgName: org.name,
    members: plan.members,
    removedCount: plan.removed.length,
    keptCount: plan.protected.length,
  };
}

export type OrganisationDeleteResult =
  | {
      success: true;
      deletedOrganisation: boolean;
      deletedOrgData: string[];
      /** The member accounts that were removed. */
      removedMembers: number;
      /** The member accounts that were kept and detached. */
      keptMembers: number;
      /** Set when something could not be removed, so it is never a silent gap. */
      warnings: string[];
    }
  | { success: false; error: string };

/**
 * Deletes an organisation and everything belonging to it.
 *
 * The members are handled explicitly, because deleting the organisation row
 * cascades to their profile rows. Every member's account is deleted except
 * the platform administrators', who are detached instead — deleting one of
 * them would lock the administrator out of this very panel, with no way
 * back in, because the allowlist is a list of addresses.
 */
export async function deletePlatformOrganisation(
  orgId: string,
): Promise<OrganisationDeleteResult> {
  const auth = await requirePlatformAdmin();
  if (!auth.ok) return { success: false, error: auth.error };
  const service = auth.service;

  if (!orgId) return { success: false, error: "No organisation selected" };

  const { data: org } = await service
    .from("organizations")
    .select("id, name")
    .eq("id", orgId)
    .maybeSingle();

  if (!org) return { success: false, error: "Organisation not found" };

  const memberRows = await readOrganisationMembers(service, orgId);
  const plan = planOrganisationDelete(
    memberRows,
    process.env.PLATFORM_ADMIN_EMAILS,
    process.env.PLATFORM_ADMIN_USER_IDS,
  );

  const warnings: string[] = [];

  // The organisation and its records go first. The members who are being
  // kept are detached before the row is deleted, or the cascade would take
  // their profile with it.
  const outcome = await deleteOrganisationData(service, orgId, plan.protected);
  warnings.push(...outcome.errors);

  // Now the members whose accounts go with it. Their profile rows have
  // already been removed by the cascade, but the rows that point at the
  // profile still have to be cleared, or the auth delete is refused.
  let removedMembers = 0;
  for (const memberId of plan.removed) {
    const references = await clearProfileReferences(service, memberId);
    warnings.push(...references.errors);

    const { error } = await service.auth.admin.deleteUser(memberId);
    if (error) {
      warnings.push(`account ${memberId}: ${error.message}`);
      continue;
    }
    removedMembers += 1;
  }

  return {
    success: true,
    deletedOrganisation: outcome.cleared.includes("organizations"),
    deletedOrgData: outcome.cleared,
    removedMembers,
    keptMembers: plan.protected.length,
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