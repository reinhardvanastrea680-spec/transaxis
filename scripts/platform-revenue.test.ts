import assert from "node:assert/strict";

import {
  buildRevenueReport,
  monthlyEquivalent,
  type RevenuePaymentRow,
} from "../src/lib/platform-revenue.ts";

/**
 * The revenue report.
 *
 * The live trail is the only source of truth about what was paid, so these
 * tests pin down the decisions that make the numbers honest:
 *
 *   - where the amount came from, and that the source is reported;
 *   - what counts as a renewal and what does not;
 *   - that a payment whose amount disagrees with the price is flagged
 *     rather than quietly corrected;
 *   - that a payment with no usable plan or amount contributes no money.
 */

let passed = 0;
const failures: string[] = [];

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    failures.push(`${name}: ${(error as Error).message}`);
  }
}

const ORGS = [
  { id: "org-a", name: "Acme", plan: "standard", billing_cycle: "monthly", team_size: 3 },
  { id: "org-b", name: "Globex", plan: "pro", billing_cycle: "monthly", team_size: 12 },
];

function paymentRow(
  orgId: string,
  createdAt: string,
  metadata: Record<string, unknown>,
): RevenuePaymentRow {
  return { org_id: orgId, action: "billing.payment_succeeded", metadata, created_at: createdAt };
}

// --- the amount ---

test("the recorded amount is used when the row carries one", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", {
        plan: "standard",
        cycle: "monthly",
        amount: 3_500_000,
      }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.totalCollectedKobo, 3_500_000);
  assert.equal(report.recordedAmountKobo, 3_500_000);
  assert.equal(report.derivedAmountKobo, 0);
  assert.equal(report.payments[0]?.amountSource, "recorded");
});

test("the price table is used when the row has no amount", () => {
  // The price table is what the checkout charges, so it is the truth about
  // what that plan cost — not a guess. The report says where it came from.
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", {
        plan: "standard",
        cycle: "monthly",
        reference: "T1",
      }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.totalCollectedKobo, 3_500_000);
  assert.equal(report.derivedAmountKobo, 3_500_000);
  assert.equal(report.recordedAmountKobo, 0);
  assert.equal(report.payments[0]?.amountSource, "price-table");
});

test("a yearly payment is counted in full, not divided", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-b", "2026-11-15T10:00:00.000Z", {
        plan: "pro",
        cycle: "annual",
      }),
    ],
    organizations: ORGS,
  });

  // ₦576,000 in one go. The monthly equivalent is a different number and
  // is reported separately.
  assert.equal(report.totalCollectedKobo, 57_600_000);
  assert.equal(monthlyEquivalent("pro", "annual"), 4_800_000);
  assert.equal(monthlyEquivalent("pro", "monthly"), 6_000_000);
});

test("a payment with no plan and no amount contributes no money but is still counted", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", { reference: "T-unknown" }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.totalCollectedKobo, 0);
  assert.equal(report.paymentCount, 1);
  assert.equal(report.unknownAmountPayments, 1);
  assert.equal(report.payments[0]?.amountSource, "unknown");
});

test("a payment whose amount disagrees with the price is flagged, not corrected", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", {
        plan: "standard",
        cycle: "monthly",
        amount: 1_000_000,
        expected_amount: 3_500_000,
      }),
    ],
    organizations: ORGS,
  });

  // The money that arrived is the money that arrived.
  assert.equal(report.totalCollectedKobo, 1_000_000);
  // And the disagreement is reported.
  assert.equal(report.mismatchedPayments, 1);
  assert.equal(report.payments[0]?.amountMismatch, true);
});

test("a recorded zero is a real payment that collected nothing", () => {
  // A fully discounted voucher really did pay nothing. Reporting the list
  // price for it would overstate the revenue, so the recorded zero stands
  // and the payment is still counted.
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", {
        plan: "standard",
        cycle: "monthly",
        amount: 0,
      }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.totalCollectedKobo, 0);
  assert.equal(report.paymentCount, 1);
  assert.equal(report.unknownAmountPayments, 0);
  assert.equal(report.payments[0]?.amountSource, "recorded");
});

test("a negative amount is nonsense and falls back to the price table", () => {
  // A negative amount cannot be a payment. It is treated as absent, so the
  // price table answers instead — and the row is still counted.
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", {
        plan: "standard",
        cycle: "monthly",
        amount: -500,
      }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.totalCollectedKobo, 3_500_000);
  assert.equal(report.payments[0]?.amountSource, "price-table");
});

// --- new subscriptions versus renewals ---

test("the first payment from an organisation is a new subscription", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", { plan: "standard", cycle: "monthly" }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.newSubscriptions, 1);
  assert.equal(report.renewals, 0);
  assert.equal(report.payments[0]?.isNewSubscription, true);
  assert.equal(report.payments[0]?.isRenewal, false);
});

test("a later payment from the same organisation is a renewal", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", { plan: "standard", cycle: "monthly" }),
      paymentRow("org-a", "2026-12-15T10:00:00.000Z", { plan: "standard", cycle: "monthly" }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.newSubscriptions, 1);
  assert.equal(report.renewals, 1);
  assert.equal(report.payments[0]?.isRenewal, true);
  assert.equal(report.payments[0]?.isNewSubscription, false);
});

test("two organisations each start their own subscription", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", { plan: "standard", cycle: "monthly" }),
      paymentRow("org-b", "2026-11-20T10:00:00.000Z", { plan: "pro", cycle: "monthly" }),
      paymentRow("org-a", "2026-12-15T10:00:00.000Z", { plan: "standard", cycle: "monthly" }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.newSubscriptions, 2);
  assert.equal(report.renewals, 1);
  assert.equal(report.payingOrganisations, 2);
});

test("changing plan mid-stream is a renewal and a plan change", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", { plan: "standard", cycle: "monthly" }),
      paymentRow("org-a", "2026-12-15T10:00:00.000Z", { plan: "pro", cycle: "monthly" }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.renewals, 1);
  assert.equal(report.planChanges, 1);
  assert.equal(report.payments[0]?.isPlanChange, true);
});

test("changing the billing cycle mid-stream is a cycle change", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", { plan: "standard", cycle: "monthly" }),
      paymentRow("org-a", "2026-12-15T10:00:00.000Z", { plan: "standard", cycle: "annual" }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.payments[0]?.isCycleChange, true);
  assert.equal(report.payments[0]?.isPlanChange, false);
});

// --- the monthly chart ---

test("payments are grouped into months, oldest first", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-b", "2026-12-15T10:00:00.000Z", { plan: "pro", cycle: "monthly" }),
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", { plan: "standard", cycle: "monthly" }),
      paymentRow("org-a", "2026-12-20T10:00:00.000Z", { plan: "standard", cycle: "monthly" }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.months.length, 2);
  assert.equal(report.months[0]?.key, "2026-11");
  assert.equal(report.months[1]?.key, "2026-12");
  assert.equal(report.months[0]?.collectedKobo, 3_500_000);
  assert.equal(report.months[1]?.collectedKobo, 9_500_000);
  assert.equal(report.months[1]?.payments, 2);
});

test("a month records its new subscriptions and renewals separately", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-12-15T10:00:00.000Z", { plan: "standard", cycle: "monthly" }),
      paymentRow("org-a", "2026-12-20T10:00:00.000Z", { plan: "standard", cycle: "monthly" }),
      paymentRow("org-b", "2026-12-22T10:00:00.000Z", { plan: "pro", cycle: "monthly" }),
    ],
    organizations: ORGS,
  });

  const december = report.months.find((month) => month.key === "2026-12");
  assert.equal(december?.newSubscriptions, 2);
  assert.equal(december?.renewals, 1);
});

// --- by plan ---

test("revenue is grouped by the plan that was paid", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", { plan: "standard", cycle: "monthly" }),
      paymentRow("org-b", "2026-11-20T10:00:00.000Z", { plan: "pro", cycle: "monthly" }),
      paymentRow("org-b", "2026-12-20T10:00:00.000Z", { plan: "pro", cycle: "monthly" }),
    ],
    organizations: ORGS,
  });

  const pro = report.byPlan.find((entry) => entry.plan === "pro");
  const standard = report.byPlan.find((entry) => entry.plan === "standard");

  assert.equal(pro?.collectedKobo, 12_000_000);
  assert.equal(pro?.payments, 2);
  assert.equal(pro?.organisations, 1);
  assert.equal(standard?.collectedKobo, 3_500_000);
  assert.equal(standard?.organisations, 1);
  // Biggest first.
  assert.equal(report.byPlan[0]?.plan, "pro");
});

test("a payment with no plan is not attributed to a plan", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", { reference: "T-unknown" }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.byPlan.length, 0);
});

// --- churn ---

test("a subscription that ended is reported as churn", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", { plan: "standard", cycle: "monthly" }),
      {
        org_id: "org-a",
        action: "billing.subscription_ended",
        metadata: { event: "subscription.not_renew" },
        created_at: "2026-12-15T10:00:00.000Z",
      },
    ],
    organizations: ORGS,
  });

  assert.equal(report.churned, 1);
  assert.equal(report.churn.length, 1);
  assert.equal(report.churn[0]?.orgName, "Acme");
  assert.equal(report.churn[0]?.reason, "subscription.not_renew");
  assert.equal(report.churn[0]?.plan, "standard");
});

test("a subscription that ended with no reason still counts as churn", () => {
  const report = buildRevenueReport({
    events: [
      {
        org_id: "org-a",
        action: "billing.subscription_ended",
        metadata: {},
        created_at: "2026-12-15T10:00:00.000Z",
      },
    ],
    organizations: ORGS,
  });

  assert.equal(report.churned, 1);
  assert.equal(report.churn[0]?.reason, null);
});

// --- test transactions ---

test("a test transaction is not counted as revenue", () => {
  // The checks that exercise the checkout write their rows into the same
  // billing trail the revenue is read from. Two of them were there when
  // this was written, and they added ₦70,000 to a figure that should have
  // been ₦270,000.
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", {
        plan: "standard",
        cycle: "monthly",
        reference: "T250523515781297",
      }),
      paymentRow("org-a", "2026-11-15T11:00:00.000Z", {
        plan: "standard",
        cycle: "monthly",
        reference: "RACETEST_1794741758660",
      }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.totalCollectedKobo, 3_500_000);
  assert.equal(report.paymentCount, 1);
  // And it is reported rather than quietly dropped.
  assert.equal(report.testPayments, 1);
  assert.equal(report.testAmountKobo, 3_500_000);
});

test("a test transaction is left out of the monthly chart and the plan split", () => {
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", {
        plan: "standard",
        cycle: "monthly",
        reference: "RACETEST_1",
      }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.months.length, 0);
  assert.equal(report.byPlan.length, 0);
  assert.equal(report.newSubscriptions, 0);
  assert.equal(report.renewals, 0);
  assert.equal(report.payingOrganisations, 0);
});

test("a real reference is never mistaken for a test", () => {
  // Paystack references are a T-prefixed transaction code or a long hex
  // string. Neither carries the word "test".
  const report = buildRevenueReport({
    events: [
      paymentRow("org-a", "2026-11-15T10:00:00.000Z", {
        plan: "standard",
        cycle: "monthly",
        reference: "T250523515781297",
      }),
      paymentRow("org-b", "2026-11-16T10:00:00.000Z", {
        plan: "pro",
        cycle: "monthly",
        reference: "ca276444206c0d4bb681db583f663a31a5090867eb85fb64",
      }),
    ],
    organizations: ORGS,
  });

  assert.equal(report.testPayments, 0);
  assert.equal(report.paymentCount, 2);
  assert.equal(report.totalCollectedKobo, 9_500_000);
});

// --- empty ---

test("no payments at all is an empty report, not an error", () => {
  const report = buildRevenueReport({ events: [], organizations: ORGS });

  assert.equal(report.totalCollectedKobo, 0);
  assert.equal(report.paymentCount, 0);
  assert.equal(report.months.length, 0);
  assert.equal(report.byPlan.length, 0);
  assert.equal(report.lastPaymentAt, null);
  assert.equal(report.payingOrganisations, 0);
});

test("an organisation that has never paid is not counted as a payer", () => {
  const report = buildRevenueReport({
    events: [],
    organizations: [
      ...ORGS,
      { id: "org-c", name: "Fresh", plan: "trial", billing_cycle: null, team_size: 1 },
    ],
  });

  assert.equal(report.payingOrganisations, 0);
});

if (failures.length) {
  console.error(`\nFAIL ${failures.length} revenue test(s)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`PASS ${passed} revenue tests`);
