import assert from "node:assert/strict";
import { isPlatformAdmin } from "../src/lib/platform-admin.ts";
import { buildPlatformDashboard } from "../src/lib/platform-admin-data.ts";

let passed = 0;
const failures: string[] = [];
const queue: Array<{ name: string; fn: () => void | Promise<void> }> = [];

function test(name: string, fn: () => void | Promise<void>) {
  queue.push({ name, fn });
}

const EMAILS = " founder@transaxis.com.ng, PARTNER@transaxis.com.ng ";
const IDS = "founder-user-id, partner-user-id";

test("only explicitly allowlisted founder emails receive platform access", () => {
  assert.equal(isPlatformAdmin({ id: "ordinary-user", email: "FOUNDER@transaxis.com.ng" }, EMAILS, ""), true);
  assert.equal(isPlatformAdmin({ id: "ordinary-user", email: "partner@transaxis.com.ng" }, EMAILS, ""), true);
  assert.equal(isPlatformAdmin({ id: "org-owner", email: "owner@customer.com" }, EMAILS, ""), false);
});

test("an organisation owner role or an empty allowlist grants no platform access", () => {
  assert.equal(isPlatformAdmin({ id: "org-owner", email: "founder@transaxis.com.ng" }, "", ""), false);
  assert.equal(isPlatformAdmin({ id: "org-owner", email: "founder@transaxis.com.ng" }, undefined, undefined), false);
  assert.equal(isPlatformAdmin({ id: "org-owner", email: null }, EMAILS, IDS), false);
});

test("stable user IDs can authorize founders without relying on an email address", () => {
  assert.equal(isPlatformAdmin({ id: "founder-user-id", email: null }, EMAILS, IDS), true);
  assert.equal(isPlatformAdmin({ id: "ordinary-user", email: "founder@transaxis.com.ng" }, EMAILS, IDS), true);
  assert.equal(isPlatformAdmin({ id: "ordinary-user", email: null }, EMAILS, IDS), false);
});

test("builds founder metrics, subscription dates, and warehouse details from real schema rows", () => {
  const result = buildPlatformDashboard({
    now: new Date("2026-12-04T12:00:00.000Z"),
    organizations: [
      { id: "org-pro", name: "Paid Logistics", created_at: "2026-01-01T00:00:00.000Z", plan: "pro", trial_ends_at: null, plan_renews_at: "2026-12-15T00:00:00.000Z", billing_cycle: "monthly" },
      { id: "org-trial", name: "Trial Distribution", created_at: "2026-12-01T00:00:00.000Z", plan: "trial", trial_ends_at: "2026-12-15T00:00:00.000Z", plan_renews_at: null, billing_cycle: null },
      { id: "org-expired", name: "Expired Transport", created_at: "2026-11-01T00:00:00.000Z", plan: "standard", trial_ends_at: null, plan_renews_at: "2026-11-15T00:00:00.000Z", billing_cycle: "monthly" },
    ],
    profiles: [
      { id: "user-owner", org_id: "org-pro", full_name: "Ada Owner", role: "owner", created_at: "2026-01-01T00:00:00.000Z" },
      { id: "user-trial", org_id: "org-trial", full_name: "Tunde Trial", role: "owner", created_at: "2026-12-01T00:00:00.000Z" },
      { id: "user-unassigned", org_id: null, full_name: null, role: "staff", created_at: "2026-12-03T00:00:00.000Z" },
    ],
    authUsers: [
      { id: "user-owner", email: "ada@example.com", created_at: "2026-01-01T00:00:00.000Z", last_sign_in_at: "2026-12-04T08:00:00.000Z", email_confirmed_at: "2026-01-01T00:00:00.000Z", user_metadata: {} },
      { id: "user-trial", email: "tunde@example.com", created_at: "2026-12-01T00:00:00.000Z", last_sign_in_at: null, email_confirmed_at: null, user_metadata: {} },
      { id: "user-unassigned", email: "new@example.com", created_at: "2026-12-03T00:00:00.000Z", last_sign_in_at: null, email_confirmed_at: null, user_metadata: {} },
    ],
    warehouses: [
      { id: "warehouse-1", org_id: "org-pro", name: "Abuja Central", location: "Garki, Abuja", created_at: "2026-01-02T00:00:00.000Z" },
      { id: "warehouse-2", org_id: "org-trial", name: "Main site", location: null, created_at: "2026-12-01T00:00:00.000Z" },
    ],
    billingEvents: [
      { org_id: "org-pro", action: "billing.payment_succeeded", metadata: { plan: "standard", cycle: "monthly" }, created_at: "2026-09-01T00:00:00.000Z" },
      { org_id: "org-pro", action: "billing.payment_succeeded", metadata: { plan: "pro", cycle: "monthly" }, created_at: "2026-11-01T00:00:00.000Z" },
      { org_id: "org-pro", action: "billing.payment_succeeded", metadata: { plan: "pro", cycle: "monthly" }, created_at: "2026-12-01T00:00:00.000Z" },
    ],
  });

  assert.equal(result.metrics.organizations, 3);
  assert.equal(result.metrics.users, 3);
  assert.equal(result.metrics.paidOrganizations, 1);
  assert.equal(result.metrics.trials, 1);
  assert.equal(result.metrics.warehouses, 2);
  assert.equal(result.metrics.newOrganizations30d, 1);
  assert.equal(result.metrics.newUsers30d, 2);
  assert.equal(result.metrics.estimatedMrrKobo, 6_000_000);

  const paid = result.organizations.find((org) => org.id === "org-pro");
  assert.equal(paid?.currentPlan, "pro");
  assert.equal(paid?.planStartedAt, "2026-11-01T00:00:00.000Z");
  assert.equal(paid?.firstPaidAt, "2026-09-01T00:00:00.000Z");
  assert.equal(paid?.lastPaymentAt, "2026-12-01T00:00:00.000Z");
  assert.equal(paid?.owners[0]?.email, "ada@example.com");
  assert.equal(paid?.warehouses[0]?.location, "Garki, Abuja");

  const expired = result.organizations.find((org) => org.id === "org-expired");
  assert.equal(expired?.currentPlan, "free");
  assert.equal(expired?.status, "expired");
  assert.equal(expired?.planStartedAt, null);

  const unassigned = result.users.find((user) => user.id === "user-unassigned");
  assert.equal(unassigned?.orgName, "No organisation");
  assert.equal(unassigned?.emailConfirmed, false);
});

test("judges every organisation against the dashboard's own moment, not the wall clock", () => {
  // This is the trap: `resolvePlanId` used to read the wall clock while the
  // dashboard had its own `now`, so the two disagreed. The fixture below has
  // a trial that ends on 2026-12-15 and a dashboard dated 2026-12-04, and it
  // counted as a trial. Once the wall clock passed 2026-12-15 the same
  // fixture reported no trial and a third of the revenue — the test only
  // failed from that day onwards, and the dashboard disagreed with itself
  // about which organisations were on a trial.
  const result = buildPlatformDashboard({
    now: new Date("2026-12-04T12:00:00.000Z"),
    organizations: [
      { id: "org-trial", name: "Trial", created_at: "2026-12-01T00:00:00.000Z", plan: "trial", trial_ends_at: "2026-12-15T00:00:00.000Z", plan_renews_at: null, billing_cycle: null },
    ],
    profiles: [], authUsers: [], warehouses: [], billingEvents: [],
  });

  assert.equal(result.metrics.trials, 1);
  assert.equal(result.organizations[0]?.currentPlan, "trial");
  assert.equal(result.organizations[0]?.status, "trial");
});

test("does not estimate revenue from expired plans or invent missing payment history", () => {
  const result = buildPlatformDashboard({
    now: new Date("2026-12-04T12:00:00.000Z"),
    organizations: [{ id: "org-old", name: "Old customer", created_at: "2025-01-01T00:00:00.000Z", plan: "max", trial_ends_at: null, plan_renews_at: null, billing_cycle: null }],
    profiles: [], authUsers: [], warehouses: [], billingEvents: [],
  });
  assert.equal(result.metrics.estimatedMrrKobo, 8_500_000);
  assert.equal(result.organizations[0]?.planStartedAt, null);
  assert.equal(result.organizations[0]?.lastPaymentAt, null);
});

test("uses the earliest member signup when an organisation has no creation timestamp", () => {
  const result = buildPlatformDashboard({
    now: new Date("2026-12-04T12:00:00.000Z"),
    organizations: [{ id: "org-legacy", name: "Legacy organisation", created_at: null, plan: "trial", trial_ends_at: "2026-12-15T00:00:00.000Z", plan_renews_at: null, billing_cycle: null }],
    profiles: [{ id: "legacy-owner", org_id: "org-legacy", full_name: "Legacy owner", role: "owner", created_at: "2026-12-01T00:00:00.000Z" }],
    authUsers: [{ id: "legacy-owner", email: "legacy@example.com", created_at: "2026-12-01T00:00:00.000Z", user_metadata: {} }],
    warehouses: [], billingEvents: [],
  });
  assert.equal(result.organizations[0]?.joinedAt, "2026-12-01T00:00:00.000Z");
  assert.equal(result.organizations[0]?.planStartedAt, "2026-12-01T00:00:00.000Z");
});

for (const { name, fn } of queue) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    failures.push(`${name}: ${(error as Error).message}`);
  }
}

if (failures.length) {
  console.error(`FAIL ${failures.length} platform-admin test(s)`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`PASS ${passed} platform-admin tests`);
