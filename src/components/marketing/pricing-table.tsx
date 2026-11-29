import { Check, Minus } from "lucide-react";
import {
  CYCLES,
  CYCLE_LABELS,
  FREE_DISPATCHES_PER_MONTH,
  PLAN_LIMITS,
  PLAN_META,
  STANDARD_DISPATCHES_PER_MONTH,
  formatLimit,
  formatNaira,
  priceFor,
  savingsPct,
  type BillingCycle,
  type PaidPlanId,
  type PlanId,
} from "@/lib/plans";

/**
 * The price table and the limits comparison.
 *
 * Every number on this page is read from `plans.ts` — the same module the
 * checkout charges from. That is the whole point of the page: if the price
 * here and the price at Paystack are allowed to drift apart, the page becomes
 * a lie, and a pricing page that lies is worse than no pricing page, because
 * it is the one thing a customer checks against the invoice.
 *
 * Everything is server-rendered. There is no cycle toggle and no client
 * JavaScript: all three billing cycles are published at once, which is both
 * what the competitors do and what a crawler needs — a price hidden behind a
 * click is a price that does not rank.
 */

/** How the price reads depending on the cycle. */
const CYCLE_SUFFIX: Record<BillingCycle, string> = {
  monthly: "/mo",
  quarterly: "/qtr",
  annual: "/yr",
};

/** How many months one charge covers, in words. */
const CYCLE_PERIOD: Record<BillingCycle, string> = {
  monthly: "a month",
  quarterly: "3 months",
  annual: "12 months",
};

/**
 * The rows of the limits comparison.
 *
 * `value` is a function rather than a string so the number comes from the
 * plan table at render time — a row that says "150 dispatches" typed as
 * literal text is exactly the kind of copy that goes stale.
 */
type LimitRow = {
  label: string;
  hint?: string;
  value: (plan: PlanId) => string;
  /** Rendered as a tick rather than a number. */
  boolean?: boolean;
};

const LIMIT_ROWS: LimitRow[] = [
  {
    label: "Team members",
    value: (plan) => formatLimit(PLAN_LIMITS[plan].seats),
  },
  {
    label: "Products (SKUs)",
    value: (plan) => formatLimit(PLAN_LIMITS[plan].skus),
  },
  {
    label: "Warehouses",
    value: (plan) => formatLimit(PLAN_LIMITS[plan].warehouses),
  },
  {
    label: "Dispatches a month",
    hint: "A dispatch is one van run, counted per calendar month.",
    value: (plan) => formatLimit(PLAN_LIMITS[plan].dispatchesPerMonth),
  },
  {
    label: "CSV and report exports",
    value: (plan) => (PLAN_LIMITS[plan].exports ? "Included" : "—"),
    boolean: true,
  },
  {
    label: "History and audit trail",
    hint: "How far back you can read stock movements and actions.",
    value: (plan) =>
      PLAN_LIMITS[plan].historyDays === null
        ? "Forever"
        : `${PLAN_LIMITS[plan].historyDays} days`,
  },
  {
    label: "Proof-of-delivery photos",
    hint: "How long delivery photos are kept.",
    value: (plan) =>
      PLAN_LIMITS[plan].podRetentionDays === null
        ? "Kept forever"
        : `${PLAN_LIMITS[plan].podRetentionDays} days`,
  },
];

const PAID_PLANS: PaidPlanId[] = ["standard", "pro", "max"];

/** The columns of the limits comparison, free plan first. */
const COMPARED_PLANS: PlanId[] = ["free", "standard", "pro", "max"];

/**
 * The price table.
 *
 * Three cycles across, three paid plans down. The free plan is not here
 * because it costs nothing — it is explained underneath the table instead,
 * where it does not need a column.
 */
export function PricingTable() {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-left">
        <caption className="sr-only">
          Transaxis subscription prices in Nigerian naira, by plan and billing
          cycle
        </caption>
        <thead>
          <tr>
            <th scope="col" className="border-b border-line pb-3 pr-4 text-xs font-medium uppercase tracking-[0.08em] text-ink-faint">
              Plan
            </th>
            {CYCLES.map((cycle) => (
              <th
                key={cycle}
                scope="col"
                className="border-b border-line pb-3 pr-4 text-xs font-medium uppercase tracking-[0.08em] text-ink-faint"
              >
                {CYCLE_LABELS[cycle]}
                {cycle !== "monthly" && (
                  <span className="ml-1.5 normal-case tracking-normal text-brand">
                    save {savingsPct("standard", cycle)}%
                  </span>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PAID_PLANS.map((plan) => (
            <tr key={plan} className="align-top">
              <th scope="row" className="border-b border-line py-5 pr-4">
                <span className="block text-base font-medium text-ink">
                  {PLAN_META[plan].label}
                </span>
                <span className="mt-1 block max-w-[24ch] text-xs font-normal leading-5 text-ink-muted">
                  {PLAN_META[plan].blurb}
                </span>
              </th>
              {CYCLES.map((cycle) => {
                const price = priceFor(plan, cycle);
                const save = savingsPct(plan, cycle);
                return (
                  <td key={cycle} className="border-b border-line py-5 pr-4">
                    <span className="block text-lg font-semibold tabular tracking-[-0.01em] text-ink">
                      {formatNaira(price)}
                      <span className="ml-0.5 text-sm font-normal text-ink-faint">
                        {CYCLE_SUFFIX[cycle]}
                      </span>
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-ink-faint">
                      {cycle === "monthly" ? (
                        "Billed monthly"
                      ) : (
                        <>
                          {formatNaira(Math.round(price / (cycle === "quarterly" ? 3 : 12)))} a month, billed for{" "}
                          {CYCLE_PERIOD[cycle]}
                        </>
                      )}
                    </span>
                    {save > 0 && (
                      <span className="mt-1.5 inline-block text-xs font-medium text-brand">
                        Save {save}% versus monthly
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The limits comparison.
 *
 * Every plan including the free one, because the free plan is the answer for
 * a lot of people and hiding it behind a "contact us" is how you lose them.
 */
export function PlanComparisonTable() {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] border-collapse text-left">
        <caption className="sr-only">
          What each Transaxis plan includes: staff, products, warehouses,
          dispatches, exports, history and proof-of-delivery retention
        </caption>
        <thead>
          <tr>
            <th scope="col" className="border-b border-line pb-3 pr-4 text-xs font-medium uppercase tracking-[0.08em] text-ink-faint">
              What you get
            </th>
            {COMPARED_PLANS.map((plan) => (
              <th
                key={plan}
                scope="col"
                className="border-b border-line pb-3 pr-4 text-xs font-medium uppercase tracking-[0.08em] text-ink-faint"
              >
                {PLAN_META[plan].label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {LIMIT_ROWS.map((row) => (
            <tr key={row.label}>
              <th scope="row" className="border-b border-line py-4 pr-4 align-top">
                <span className="block text-sm font-medium text-ink">{row.label}</span>
                {row.hint && (
                  <span className="mt-1 block max-w-[34ch] text-xs font-normal leading-5 text-ink-faint">
                    {row.hint}
                  </span>
                )}
              </th>
              {COMPARED_PLANS.map((plan) => {
                const value = row.value(plan);
                const included = value !== "—";
                return (
                  <td
                    key={plan}
                    className="border-b border-line py-4 pr-4 align-top text-sm text-ink-muted"
                  >
                    {row.boolean ? (
                      included ? (
                        <span className="inline-flex items-center gap-1.5 text-ink">
                          <Check size={15} className="shrink-0 text-brand" aria-hidden="true" />
                          {value}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          <Minus size={15} className="shrink-0 text-ink-faint" aria-hidden="true" />
                          <span className="sr-only">Not included</span>
                          <span aria-hidden="true">—</span>
                        </span>
                      )
                    ) : (
                      <span className="tabular">{value}</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The free plan, stated plainly.
 *
 * It is not a trial of a paid plan with the paid features hidden — it is a
 * smaller product that keeps working after the trial ends, and saying so is
 * more useful than a countdown timer.
 */
export function FreePlanCard() {
  const free = PLAN_LIMITS.free;

  return (
    <div className="rounded-card border border-line bg-surface p-6 ring-1 ring-black/[0.02]">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h3 className="text-lg font-medium text-ink">Free</h3>
          <p className="mt-1 text-sm text-ink-muted">{PLAN_META.free.blurb}</p>
        </div>
        <p className="text-2xl font-semibold tabular tracking-[-0.02em] text-ink">
          ₦0
          <span className="ml-1 text-sm font-normal text-ink-faint">forever</span>
        </p>
      </div>
      <ul className="mt-5 grid gap-2 sm:grid-cols-2">
        {[
          `${formatLimit(free.seats)} team members`,
          `${formatLimit(free.skus)} products`,
          `${formatLimit(free.warehouses)} warehouse`,
          `${FREE_DISPATCHES_PER_MONTH} dispatches a month`,
          `${free.historyDays} days of history and photos`,
        ].map((item) => (
          <li key={item} className="flex items-start gap-2 text-sm text-ink-muted">
            <Check size={15} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
      <p className="mt-5 text-sm leading-6 text-ink-muted">
        Every new organisation starts on a 14-day demo of Standard, with no card
        required. When it ends you keep working on the free plan above — nothing
        is deleted and nothing is locked.
      </p>
    </div>
  );
}

/**
 * The two dispatch ceilings, quoted where a reader can see them.
 *
 * These are the two numbers that decide which plan a customer needs, and they
 * are the numbers most often guessed wrong on a pricing page.
 */
export function DispatchCeilingNote() {
  return (
    <p className="text-sm leading-6 text-ink-muted">
      The dispatch ceiling is the number that matters most.{" "}
      <strong className="font-medium text-ink">
        {STANDARD_DISPATCHES_PER_MONTH} a month on Standard
      </strong>{" "}
      — roughly five van loads a working day — and no ceiling at all on Pro and
      Max. The free plan allows {FREE_DISPATCHES_PER_MONTH} a month.
    </p>
  );
}
