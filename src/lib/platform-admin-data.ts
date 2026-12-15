import {
  MONTHS_IN_CYCLE,
  isPaidPlan,
  priceFor,
  resolvePlanId,
  type BillingCycle,
  type PlanId,
} from "./plans.ts";

export type PlatformOrgRow = {
  id: string;
  name: string;
  created_at?: string | null;
  plan: string | null;
  trial_ends_at: string | null;
  plan_renews_at: string | null;
  billing_cycle: string | null;
};

export type PlatformProfileRow = {
  id: string;
  org_id: string | null;
  full_name: string | null;
  role: string;
  created_at: string;
};

export type PlatformAuthUser = {
  id: string;
  email?: string | null;
  created_at: string;
  last_sign_in_at?: string | null;
  email_confirmed_at?: string | null;
  user_metadata?: Record<string, unknown>;
};

export type PlatformWarehouseRow = {
  id: string;
  org_id: string;
  name: string;
  location: string | null;
  created_at: string;
};

export type PlatformBillingEventRow = {
  org_id: string;
  action: string;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type PlatformUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  orgId: string | null;
  orgName: string;
  joinedAt: string;
  lastSignInAt: string | null;
  emailConfirmed: boolean;
};

export type PlatformWarehouse = {
  id: string;
  orgId: string;
  orgName: string;
  name: string;
  location: string | null;
  createdAt: string;
};

export type PlatformOrganization = {
  id: string;
  name: string;
  joinedAt: string | null;
  currentPlan: PlanId;
  storedPlan: PlanId;
  status: "active" | "trial" | "free" | "expired";
  billingCycle: BillingCycle | null;
  planStartedAt: string | null;
  firstPaidAt: string | null;
  lastPaymentAt: string | null;
  expiresAt: string | null;
  trialEndsAt: string | null;
  teamSize: number;
  owners: Array<{ id: string; name: string; email: string }>;
  warehouses: PlatformWarehouse[];
};

export type PlatformDashboardData = {
  generatedAt: string;
  metrics: {
    organizations: number;
    users: number;
    warehouses: number;
    paidOrganizations: number;
    trials: number;
    newOrganizations30d: number;
    newUsers30d: number;
    estimatedMrrKobo: number;
  };
  planCounts: Record<PlanId, number>;
  organizations: PlatformOrganization[];
  users: PlatformUser[];
  warehouses: PlatformWarehouse[];
};

const PLAN_IDS = new Set<PlanId>(["free", "trial", "standard", "pro", "max"]);
const DAY_MS = 86_400_000;

function planId(value: string | null): PlanId {
  const candidate = (value ?? "free") as PlanId;
  return PLAN_IDS.has(candidate) ? candidate : "free";
}

function cycle(value: string | null): BillingCycle | null {
  return value === "monthly" || value === "quarterly" || value === "annual"
    ? value
    : null;
}

function descending(a: string | null | undefined, b: string | null | undefined): number {
  return (b ? new Date(b).getTime() : 0) - (a ? new Date(a).getTime() : 0);
}

export function buildPlatformDashboard(args: {
  organizations: PlatformOrgRow[];
  profiles: PlatformProfileRow[];
  authUsers: PlatformAuthUser[];
  warehouses: PlatformWarehouseRow[];
  billingEvents: PlatformBillingEventRow[];
  now?: Date;
}): PlatformDashboardData {
  const now = args.now ?? new Date();
  const cutoff = now.getTime() - 30 * DAY_MS;
  const profileById = new Map(args.profiles.map((profile) => [profile.id, profile]));
  const orgNameById = new Map(args.organizations.map((org) => [org.id, org.name]));

  const users: PlatformUser[] = args.authUsers.map((authUser) => {
    const profile = profileById.get(authUser.id);
    const metadataName = authUser.user_metadata?.full_name;
    const orgId = profile?.org_id ?? null;
    return {
      id: authUser.id,
      name:
        profile?.full_name ||
        (typeof metadataName === "string" ? metadataName : "") ||
        authUser.email ||
        "Unnamed user",
      email: authUser.email || "No email recorded",
      role: profile?.role ?? "staff",
      orgId,
      orgName: orgId ? (orgNameById.get(orgId) ?? "Unknown organisation") : "No organisation",
      joinedAt: authUser.created_at || profile?.created_at || "",
      lastSignInAt: authUser.last_sign_in_at ?? null,
      emailConfirmed: Boolean(authUser.email_confirmed_at),
    };
  }).sort((a, b) => descending(a.joinedAt, b.joinedAt));

  const warehouses: PlatformWarehouse[] = args.warehouses.map((warehouse) => ({
    id: warehouse.id,
    orgId: warehouse.org_id,
    orgName: orgNameById.get(warehouse.org_id) ?? "Unknown organisation",
    name: warehouse.name,
    location: warehouse.location,
    createdAt: warehouse.created_at,
  })).sort((a, b) => descending(a.createdAt, b.createdAt));

  const organizations: PlatformOrganization[] = args.organizations.map((row) => {
    const storedPlan = planId(row.plan);
    // Judged against the dashboard's own "now", not the wall clock, so the
    // plan, the status and the 30-day window all describe the same moment.
    const currentPlan = resolvePlanId(row, now);
    const billingCycle = cycle(row.billing_cycle);
    const events = args.billingEvents
      .filter((event) => event.org_id === row.id)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    const payments = events.filter((event) => event.action === "billing.payment_succeeded");
    const memberJoinedDates = users
      .filter((user) => user.orgId === row.id && user.joinedAt)
      .map((user) => user.joinedAt)
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
    const joinedAt = row.created_at ?? memberJoinedDates[0] ?? null;

    let planStartedAt: string | null = null;
    if (storedPlan === "trial") {
      planStartedAt = joinedAt;
    } else if (storedPlan === "free") {
      planStartedAt = [...events].reverse().find(
        (event) => event.action === "billing.downgraded_to_free",
      )?.created_at ?? null;
    } else {
      // Renewals keep the current plan's start date. A different paid plan
      // starts a new run, so switching Pro → Standard → Pro does not revive
      // the first Pro subscription's original date.
      for (const payment of payments) {
        if (payment.metadata.plan === storedPlan) {
          planStartedAt ??= payment.created_at;
        } else {
          planStartedAt = null;
        }
      }
    }

    const status: PlatformOrganization["status"] = storedPlan === "trial"
      ? (currentPlan === "trial" ? "trial" : "expired")
      : isPaidPlan(storedPlan)
        ? (isPaidPlan(currentPlan) ? "active" : "expired")
        : "free";

    return {
      id: row.id,
      name: row.name,
      joinedAt,
      currentPlan,
      storedPlan,
      status,
      billingCycle,
      planStartedAt,
      firstPaidAt: payments[0]?.created_at ?? null,
      lastPaymentAt: payments.at(-1)?.created_at ?? null,
      expiresAt: isPaidPlan(storedPlan) ? row.plan_renews_at : storedPlan === "trial" ? row.trial_ends_at : null,
      trialEndsAt: row.trial_ends_at,
      teamSize: users.filter((user) => user.orgId === row.id).length,
      owners: users
        .filter((user) => user.orgId === row.id && user.role === "owner")
        .map(({ id, name, email }) => ({ id, name, email })),
      warehouses: warehouses.filter((warehouse) => warehouse.orgId === row.id),
    };
  }).sort((a, b) => descending(a.joinedAt, b.joinedAt));

  const planCounts: Record<PlanId, number> = {
    free: 0,
    trial: 0,
    standard: 0,
    pro: 0,
    max: 0,
  };
  for (const org of organizations) planCounts[org.currentPlan] += 1;

  const estimatedMrrKobo = Math.round(organizations.reduce((total, org) => {
    if (!isPaidPlan(org.currentPlan)) return total;
    const billingCycle = org.billingCycle ?? "monthly";
    return total + priceFor(org.currentPlan, billingCycle) / MONTHS_IN_CYCLE[billingCycle];
  }, 0));

  return {
    generatedAt: now.toISOString(),
    metrics: {
      organizations: organizations.length,
      users: users.length,
      warehouses: warehouses.length,
      paidOrganizations: organizations.filter((org) => isPaidPlan(org.currentPlan)).length,
      trials: planCounts.trial,
      newOrganizations30d: organizations.filter(
        (org) => org.joinedAt && new Date(org.joinedAt).getTime() >= cutoff,
      ).length,
      newUsers30d: users.filter(
        (user) => new Date(user.joinedAt).getTime() >= cutoff,
      ).length,
      estimatedMrrKobo,
    },
    planCounts,
    organizations,
    users,
    warehouses,
  };
}
