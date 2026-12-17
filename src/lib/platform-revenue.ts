/**
 * Revenue for the platform-admin dashboard.
 *
 * Everything here comes from the billing audit trail. There is no
 * subscriptions table, so the audit log IS the record of what was paid,
 * who paid it, and when.
 *
 * Three rules this module follows, because getting any of them wrong makes
 * the panel lie:
 *
 *  1. **Nothing is invented.** A payment row carries the plan and the
 *     cycle. The amount comes from the recorded `amount` when the row has
 *     one — including a recorded zero, which is a real payment that
 *     collected nothing — and from the price table when it does not. The
 *     price table is what the checkout charges, so it is the truth about
 *     what that plan cost, not a guess. A row with neither a usable plan
 *     nor an amount is counted as a payment but contributes no money, and
 *     says so.
 *
 *  2. **A renewal is a payment from an organisation that already paid.**
 *     The first payment from an organisation is a new subscription. Every
 *     later payment is a renewal, because the organisation had already
 *     bought in. A change of plan mid-stream is still a renewal of the
 *     relationship, and is reported as a plan change as well.
 *
 *  3. **Collected revenue and MRR are different things.** Collected
 *     revenue is money that actually arrived, summed from the trail.
 *     MRR is what the current plans would bring in each month, normalised.
 *     The panel shows both, and says which is which.
 */

import {
  CYCLE_LABELS,
  MONTHS_IN_CYCLE,
  PRICE_TABLE,
  isPaidPlan,
  type BillingCycle,
  type PaidPlanId,
  type PlanId,
} from "./plans.ts";

export type RevenuePaymentRow = {
  org_id: string;
  action: string;
  metadata: Record<string, unknown>;
  created_at: string;
};

export type RevenueOrgNameRow = {
  id: string;
  name: string;
  plan: string | null;
  billing_cycle: string | null;
  team_size: number;
};

/** One payment, worked out. */
export type RevenuePayment = {
  id: string;
  orgId: string;
  orgName: string;
  plan: PaidPlanId | null;
  cycle: BillingCycle | null;
  amountKobo: number;
  /** Where the amount came from — recorded, or the price table. */
  amountSource: "recorded" | "price-table" | "unknown";
  reference: string | null;
  source: string | null;
  paidAt: string;
  /** The first payment this organisation ever made. */
  isNewSubscription: boolean;
  /** A later payment, from an organisation that had already paid. */
  isRenewal: boolean;
  /** The plan differed from the one they paid last time. */
  isPlanChange: boolean;
  /** The amount did not match what the plan costs. */
  amountMismatch: boolean;
  /** The cycle differs from the one they paid last time. */
  isCycleChange: boolean;
  /** How many accounts the organisation had when it paid. */
  organisationSize: number;
  /** A test transaction — it is reported but it is not revenue. */
  isTest: boolean;
};

/** A subscription that ended without renewing. */
export type RevenueChurn = {
  id: string;
  orgId: string;
  orgName: string;
  endedAt: string;
  reason: string | null;
  plan: PaidPlanId | null;
};

/** One month on the revenue chart. */
export type RevenueMonth = {
  /** "2026-11" */
  key: string;
  label: string;
  /** Collected in this month, in kobo. */
  collectedKobo: number;
  /** Payments in this month. */
  payments: number;
  /** New subscriptions started in this month. */
  newSubscriptions: number;
  /** Renewals in this month. */
  renewals: number;
};

/** Revenue attributed to one plan. */
export type RevenueByPlan = {
  plan: PaidPlanId;
  label: string;
  collectedKobo: number;
  payments: number;
  organisations: number;
};

export type RevenueReport = {
  /** Money that actually arrived, in kobo. */
  totalCollectedKobo: number;
  /** Of that, how much is known from a recorded amount rather than the price table. */
  recordedAmountKobo: number;
  /** How much of the total the price table was used for. */
  derivedAmountKobo: number;
  /** Payments with no usable amount at all. */
  unknownAmountPayments: number;
  /** Test transactions in the trail. They are not revenue. */
  testPayments: number;
  /** What the test transactions would have added, had they been real. */
  testAmountKobo: number;
  /** How many payments there were. */
  paymentCount: number;
  newSubscriptions: number;
  renewals: number;
  planChanges: number;
  /** Subscriptions that ended without renewing. */
  churned: number;
  /** Payments whose amount did not match the price table. */
  mismatchedPayments: number;
  /** Organisations that have ever paid. */
  payingOrganisations: number;
  /** The most recent payment in the window. */
  lastPaymentAt: string | null;
  /** Months, oldest first, with a month for every month that has a payment. */
  months: RevenueMonth[];
  byPlan: RevenueByPlan[];
  /** Every payment, newest first. */
  payments: RevenuePayment[];
  /** Every subscription that ended, newest first. */
  churn: RevenueChurn[];
};

const MONTH_KEY = /^\d{4}-\d{2}$/;

function monthKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(key: string): string {
  if (!MONTH_KEY.test(key)) return key;
  const [year, month] = key.split("-");
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
  return new Intl.DateTimeFormat("en-NG", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/**
 * Whether a payment reference marks a test transaction.
 *
 * The billing audit trail is the only record of what was paid, and the
 * checks that exercise the checkout write their rows into it too — so the
 * trail can hold transactions that were never real money. Two of them were
 * there when this was written, both with a reference beginning `RACETEST`,
 * which together added ₦70,000 to a figure that should have been
 * ₦270,000.
 *
 * A real Paystack reference never contains the word: one is a `T`-prefixed
 * transaction code and the other a long hex string, and neither has letters
 * like these in it. So a reference carrying the word is a test, it is left
 * out of the revenue, and it is reported rather than quietly dropped.
 */
export function isTestReference(reference: string | null): boolean {
  if (!reference) return false;
  return /test/i.test(reference);
}

function asPaidPlan(value: unknown): PaidPlanId | null {
  if (typeof value !== "string") return null;
  const candidate = value as PlanId;
  return isPaidPlan(candidate) ? candidate : null;
}

function asCycle(value: unknown): BillingCycle | null {
  return value === "monthly" || value === "quarterly" || value === "annual"
    ? value
    : null;
}

/**
 * A recorded amount.
 *
 * Zero counts. A payment of ₦0 is a real payment — a fully discounted
 * voucher, say — and reporting the list price for it would overstate the
 * revenue. Only a missing, negative or nonsensical amount counts as
 * absent, and then the price table is used instead.
 */
function asAmount(value: unknown): number | null {
  if (typeof value !== "number") return null;
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

/**
 * Works out what a payment was worth.
 *
 * The recorded amount wins. The price table is the fallback, and the two
 * are compared so a payment that disagrees with the price is flagged
 * rather than quietly normalised.
 */
function resolveAmount(
  metadata: Record<string, unknown>,
  plan: PaidPlanId | null,
  cycle: BillingCycle | null,
): { amountKobo: number; source: RevenuePayment["amountSource"]; mismatch: boolean } {
  const recorded = asAmount(metadata.amount);
  const expected =
    plan && cycle ? (PRICE_TABLE[plan]?.[cycle] ?? null) : null;

  if (recorded !== null) {
    return {
      amountKobo: recorded,
      source: "recorded",
      mismatch: expected !== null && recorded !== expected,
    };
  }

  if (expected !== null) {
    return { amountKobo: expected, source: "price-table", mismatch: false };
  }

  return { amountKobo: 0, source: "unknown", mismatch: false };
}

/**
 * Builds the revenue report.
 *
 * `events` are the billing audit rows. `organizations` are the
 * organisations, with the team size already counted, so a payment can be
 * attributed to the size of the organisation that made it.
 */
export function buildRevenueReport(args: {
  events: RevenuePaymentRow[];
  organizations: RevenueOrgNameRow[];
  /** Rows for the payments, so each one can be told apart. */
  idFor?: (event: RevenuePaymentRow, index: number) => string;
}): RevenueReport {
  const orgById = new Map(args.organizations.map((org) => [org.id, org]));
  const orgName = (orgId: string) => orgById.get(orgId)?.name ?? "Unknown organisation";

  const paymentEvents = args.events
    .filter((event) => event.action === "billing.payment_succeeded")
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

  // The first payment from each organisation is a new subscription. Anything
  // after that is a renewal.
  const seenOrgs = new Set<string>();
  const payments: RevenuePayment[] = [];

  paymentEvents.forEach((event, index) => {
    const metadata = event.metadata ?? {};
    const plan = asPaidPlan(metadata.plan);
    const cycle = asCycle(metadata.cycle);
    const { amountKobo, source, mismatch } = resolveAmount(metadata, plan, cycle);

    const previous = payments
      .filter((payment) => payment.orgId === event.org_id)
      .at(-1);

    const isNewSubscription = !seenOrgs.has(event.org_id);
    seenOrgs.add(event.org_id);

    const reference =
      typeof metadata.reference === "string" && metadata.reference.trim()
        ? metadata.reference.trim()
        : null;
    const sourceLabel =
      typeof metadata.source === "string" && metadata.source.trim()
        ? metadata.source.trim()
        : null;

    payments.push({
      id: args.idFor ? args.idFor(event, index) : `${event.org_id}-${event.created_at}-${index}`,
      orgId: event.org_id,
      orgName: orgName(event.org_id),
      plan,
      cycle,
      amountKobo,
      amountSource: source,
      reference,
      source: sourceLabel,
      paidAt: event.created_at,
      isNewSubscription,
      isRenewal: !isNewSubscription,
      isPlanChange: previous ? previous.plan !== plan : false,
      isCycleChange: previous ? previous.cycle !== cycle : false,
      amountMismatch: mismatch,
      organisationSize: orgById.get(event.org_id)?.team_size ?? 0,
      isTest: isTestReference(reference),
    });
  });

  const churn: RevenueChurn[] = args.events
    .filter((event) => event.action === "billing.subscription_ended")
    .map((event, index) => {
      const metadata = event.metadata ?? {};
      // The plan is not on the row; the organisation's stored plan is the
      // closest honest answer, and it is null when there is none.
      const stored = orgById.get(event.org_id)?.plan ?? null;
      return {
        id: `${event.org_id}-${event.created_at}-${index}`,
        orgId: event.org_id,
        orgName: orgName(event.org_id),
        endedAt: event.created_at,
        reason:
          typeof metadata.event === "string" && metadata.event.trim()
            ? metadata.event.trim()
            : null,
        plan: asPaidPlan(stored),
      };
    })
    .sort((a, b) => new Date(b.endedAt).getTime() - new Date(a.endedAt).getTime());

  // --- totals ---
  let totalCollectedKobo = 0;
  let recordedAmountKobo = 0;
  let derivedAmountKobo = 0;
  let unknownAmountPayments = 0;
  let mismatchedPayments = 0;
  let testPayments = 0;
  let testAmountKobo = 0;

  // A test transaction is not money. It is counted separately so the report
  // can say how much it left out — a figure that quietly drops rows is a
  // figure nobody can check.
  const realPayments = payments.filter((payment) => !payment.isTest);

  for (const payment of payments) {
    if (payment.isTest) {
      testPayments += 1;
      testAmountKobo += payment.amountKobo;
      continue;
    }
    totalCollectedKobo += payment.amountKobo;
    if (payment.amountSource === "recorded") recordedAmountKobo += payment.amountKobo;
    else if (payment.amountSource === "price-table") derivedAmountKobo += payment.amountKobo;
    else unknownAmountPayments += 1;
    if (payment.amountMismatch) mismatchedPayments += 1;
  }

  const newSubscriptions = realPayments.filter((p) => p.isNewSubscription).length;
  const renewals = realPayments.filter((p) => p.isRenewal).length;
  const planChanges = realPayments.filter((p) => p.isPlanChange).length;

  // --- by month ---
  const monthMap = new Map<string, RevenueMonth>();
  for (const payment of realPayments) {
    const key = monthKey(payment.paidAt);
    if (!key) continue;
    let month = monthMap.get(key);
    if (!month) {
      month = {
        key,
        label: monthLabel(key),
        collectedKobo: 0,
        payments: 0,
        newSubscriptions: 0,
        renewals: 0,
      };
      monthMap.set(key, month);
    }
    month.collectedKobo += payment.amountKobo;
    month.payments += 1;
    if (payment.isNewSubscription) month.newSubscriptions += 1;
    else month.renewals += 1;
  }

  const months = [...monthMap.values()].sort((a, b) => a.key.localeCompare(b.key));

  // --- by plan ---
  const planMap = new Map<PaidPlanId, RevenueByPlan>();
  const payingOrgsByPlan = new Map<PaidPlanId, Set<string>>();
  for (const payment of realPayments) {
    if (!payment.plan) continue;
    let entry = planMap.get(payment.plan);
    if (!entry) {
      entry = {
        plan: payment.plan,
        label: payment.plan,
        collectedKobo: 0,
        payments: 0,
        organisations: 0,
      };
      planMap.set(payment.plan, entry);
      payingOrgsByPlan.set(payment.plan, new Set());
    }
    entry.collectedKobo += payment.amountKobo;
    entry.payments += 1;
    payingOrgsByPlan.get(payment.plan)?.add(payment.orgId);
  }
  for (const [plan, entry] of planMap) {
    entry.organisations = payingOrgsByPlan.get(plan)?.size ?? 0;
  }

  const PLAN_LABEL: Record<PaidPlanId, string> = {
    standard: "Standard",
    pro: "Pro",
    max: "Max",
  };
  const byPlan = [...planMap.values()]
    .map((entry) => ({ ...entry, label: PLAN_LABEL[entry.plan] }))
    .sort((a, b) => b.collectedKobo - a.collectedKobo);

  return {
    totalCollectedKobo,
    recordedAmountKobo,
    derivedAmountKobo,
    unknownAmountPayments,
    paymentCount: realPayments.length,
    newSubscriptions,
    renewals,
    planChanges,
    churned: churn.length,
    mismatchedPayments,
    testPayments,
    testAmountKobo,
    payingOrganisations: new Set(realPayments.map((p) => p.orgId)).size,
    lastPaymentAt: realPayments.at(-1)?.paidAt ?? null,
    months,
    byPlan,
    payments: [...payments].sort(
      (a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime(),
    ),
    churn,
  };
}

/**
 * What a plan's price is worth per month, for the renewal projection.
 *
 * A yearly payment is spread across twelve months, so it is comparable
 * with a monthly one.
 */
export function monthlyEquivalent(plan: PaidPlanId, cycle: BillingCycle): number {
  return Math.round(PRICE_TABLE[plan][cycle] / MONTHS_IN_CYCLE[cycle]);
}

/** The cycle labels, for display. */
export { CYCLE_LABELS };
