import { createClient as createServiceClient, type SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { supabaseUrl } from "@/lib/supabase/server-keys";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isPlatformAdmin } from "./platform-admin";
import {
  buildPlatformDashboard,
  type PlatformAuthUser,
  type PlatformBillingEventRow,
  type PlatformDashboardData,
  type PlatformOrgRow,
  type PlatformProfileRow,
  type PlatformWarehouseRow,
} from "./platform-admin-data";
import {
  buildRevenueReport,
  type RevenueOrgNameRow,
  type RevenuePaymentRow,
  type RevenueReport,
} from "./platform-revenue";

const PAGE_SIZE = 1_000;

export type PlatformDashboardResult =
  | {
      status: "ready";
      data: PlatformDashboardData;
      revenue: RevenueReport;
      adminEmail: string;
    }
  | { status: "unauthenticated" }
  | { status: "forbidden" }
  | { status: "not_configured" };

function serviceClient(): SupabaseClient | null {
  const url = supabaseUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createServiceClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

type PageResult<T> = {
  data: T[] | null;
  error: { message: string } | null;
};

/** PostgREST commonly caps a response at 1,000 rows. Page until every row is read. */
async function allRows<T>(
  query: (from: number, to: number) => Promise<PageResult<T>>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await query(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

async function allAuthUsers(service: SupabaseClient): Promise<PlatformAuthUser[]> {
  const users: PlatformAuthUser[] = [];
  for (let page = 1; ; page += 1) {
    const { data, error } = await service.auth.admin.listUsers({
      page,
      perPage: PAGE_SIZE,
    });
    if (error) throw new Error(error.message);
    const batch = (data.users ?? []) as PlatformAuthUser[];
    users.push(...batch);
    if (batch.length < PAGE_SIZE) return users;
  }
}

export async function getPlatformDashboard(): Promise<PlatformDashboardResult> {
  if (!isSupabaseConfigured()) return { status: "not_configured" };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { status: "unauthenticated" };

  const allowed = isPlatformAdmin(
    user,
    process.env.PLATFORM_ADMIN_EMAILS,
    process.env.PLATFORM_ADMIN_USER_IDS,
  );
  if (!allowed) return { status: "forbidden" };

  // This client never reaches the browser. The route authenticates the session
  // and checks the separate platform allowlist before any cross-tenant query.
  const service = serviceClient();
  if (!service) return { status: "not_configured" };

  const [organizations, profiles, warehouses, billingEvents, authUsers] = await Promise.all([
    allRows<PlatformOrgRow>(async (from, to) => {
      const { data, error } = await service
        .from("organizations")
        .select("id, name, plan, trial_ends_at, plan_renews_at, billing_cycle")
        // Some production databases predate organizations.created_at. The
        // aggregator uses the earliest member signup when no timestamp exists.
        .order("id", { ascending: true })
        .range(from, to);
      return { data: data as PlatformOrgRow[] | null, error };
    }),
    allRows<PlatformProfileRow>(async (from, to) => {
      const { data, error } = await service
        .from("profiles")
        .select("id, org_id, full_name, role, created_at")
        .order("created_at", { ascending: false })
        .range(from, to);
      return { data: data as PlatformProfileRow[] | null, error };
    }),
    allRows<PlatformWarehouseRow>(async (from, to) => {
      const { data, error } = await service
        .from("warehouses")
        .select("id, org_id, name, location, created_at")
        .order("created_at", { ascending: false })
        .range(from, to);
      return { data: data as PlatformWarehouseRow[] | null, error };
    }),
    allRows<PlatformBillingEventRow>(async (from, to) => {
      const { data, error } = await service
        .from("audit_logs")
        .select("org_id, action, metadata, created_at")
        .in("action", [
          "billing.payment_succeeded",
          "billing.downgraded_to_free",
          // The revenue report counts a subscription that ended as churn,
          // so the event has to be read too.
          "billing.subscription_ended",
        ])
        .order("created_at", { ascending: false })
        .range(from, to);
      return { data: data as PlatformBillingEventRow[] | null, error };
    }),
    allAuthUsers(service),
  ]);

  // The revenue report needs the organisation's name and size to attribute
  // a payment to it, so the team sizes are counted from the profiles that
  // were already fetched.
  const teamSizeByOrg = new Map<string, number>();
  for (const profile of profiles) {
    if (!profile.org_id) continue;
    teamSizeByOrg.set(profile.org_id, (teamSizeByOrg.get(profile.org_id) ?? 0) + 1);
  }

  const revenueOrgs: RevenueOrgNameRow[] = organizations.map((org) => ({
    id: org.id,
    name: org.name,
    plan: org.plan,
    billing_cycle: org.billing_cycle,
    team_size: teamSizeByOrg.get(org.id) ?? 0,
  }));

  const revenue = buildRevenueReport({
    events: billingEvents as RevenuePaymentRow[],
    organizations: revenueOrgs,
  });

  return {
    status: "ready",
    adminEmail: user.email ?? "Platform administrator",
    revenue,
    data: buildPlatformDashboard({
      organizations,
      profiles,
      warehouses,
      billingEvents,
      authUsers,
    }),
  };
}
