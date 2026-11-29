import type { Metadata } from "next";
import Link from "next/link";
import { Check, ChevronRight } from "lucide-react";
import { Reveal } from "@/components/ui/reveal";
import { JsonLd } from "@/components/json-ld";
import { FaqSection } from "@/components/marketing/faq-section";
import { CtaBand } from "@/components/marketing/cta-band";
import {
  DispatchCeilingNote,
  FreePlanCard,
  PlanComparisonTable,
  PricingTable,
} from "@/components/marketing/pricing-table";
import {
  breadcrumbSchema,
  faqPageSchema,
  pageMetadata,
  pricingPageSchema,
} from "@/lib/seo";
import {
  FREE_DISPATCHES_PER_MONTH,
  STANDARD_DISPATCHES_PER_MONTH,
  formatNaira,
  priceFor,
} from "@/lib/plans";
import {
  CONTACT_PHONES,
  FOUNDING_MONTH,
  PRIMARY_PHONE,
  WHATSAPP_DEFAULT_MESSAGE,
  whatsappLink,
} from "@/lib/company";

const TITLE = "Pricing — Plans From ₦35,000 a Month";
const DESCRIPTION =
  "Transaxis pricing in naira: Standard from ₦35,000 a month, Pro ₦60,000, Max ₦85,000. Free plan, 14-day trial, no card required. Paystack-secured.";

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: "/pricing",
});

/**
 * The FAQ is one array, rendered by the component and passed to the schema.
 * The answer a visitor reads and the answer Google indexes are therefore the
 * same object — a hand-written copy of the same questions beside the markup is
 * how the two quietly diverge.
 */
const FAQ = [
  {
    q: "How much does Transaxis cost?",
    a: "Standard is ₦35,000 a month, Pro is ₦60,000 and Max is ₦85,000. Quarterly billing saves 10% and yearly billing saves 20%. Every price is in naira, so there is no exchange rate to absorb and no dollar billing surprise at the next renewal.",
  },
  {
    q: "Do I need a credit card to start?",
    a: "No. Every new organisation starts on a 14-day demo of the Standard plan, and no card is required to sign up or to use the trial. When the trial ends, the organisation drops to the free plan rather than being locked out, and nothing is deleted.",
  },
  {
    q: "What is included in the free plan?",
    a: `Three team members, ${FREE_DISPATCHES_PER_MONTH} products, one warehouse, ${FREE_DISPATCHES_PER_MONTH} dispatches a month and 30 days of history. It is a smaller product, not a disabled one — it stays usable and your data stays yours.`,
  },
  {
    q: "What exactly counts as a dispatch?",
    a: `One dispatch is one run: a load assigned to a vehicle and a driver, from pickup through to confirmed delivery. On the Standard plan that is ${STANDARD_DISPATCHES_PER_MONTH} a month, counted per calendar month. Pro and Max have no dispatch ceiling.`,
  },
  {
    q: "Can I change plan later, and what happens to my data?",
    a: "You can move between plans at any time from the billing page. Changing plan never deletes anything — a downgrade only lowers the ceilings on what you can add, and your stock, dispatches and history stay exactly as they are.",
  },
  {
    q: "How do I pay, and is it secure?",
    a: "Payments go through Paystack, which handles the card details so we never see them. You can pay by card, and the receipt is issued by Paystack automatically. Prices are shown in Nigerian naira and there are no hidden add-on fees.",
  },
  {
    q: "Do you charge per user or per transaction?",
    a: "No. A plan sets a ceiling on team size, catalogue size, warehouses and dispatches, and activity within those limits is not billed. That means the people who load vans in the morning do not cost you anything extra to invite.",
  },
  {
    q: "Can I get a refund?",
    a: "Refunds are handled case by case, as set out in our terms of service. If you are evaluating the product properly — running real dispatches through it — and it is not working for you, talk to us before you cancel.",
  },
];

export default function PricingPage() {
  const standardMonthly = formatNaira(priceFor("standard", "monthly"));

  return (
    <>
      <JsonLd
        data={[
          breadcrumbSchema([
            { name: "Home", path: "/" },
            { name: "Pricing" },
          ]),
          faqPageSchema(FAQ),
          pricingPageSchema(),
        ]}
      />

      <main className="bg-canvas text-ink">
        <nav aria-label="Breadcrumb" className="mx-auto max-w-[1200px] px-5 pt-8 sm:px-8">
          <ol className="flex items-center gap-1.5 text-xs text-ink-faint">
            <li>
              <Link href="/" className="transition-colors hover:text-ink">
                Home
              </Link>
            </li>
            <li aria-hidden="true">
              <ChevronRight size={12} />
            </li>
            <li className="text-ink-muted">Pricing</li>
          </ol>
        </nav>

        {/* Header */}
        <section className="mx-auto max-w-[1200px] px-5 pb-12 pt-10 sm:px-8 lg:pb-16">
          <Reveal>
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-brand">
              Pricing
            </p>
            <h1 className="mt-5 max-w-3xl text-[clamp(2.25rem,5vw,3.5rem)] font-semibold leading-[1.05] tracking-[-0.02em]">
              What it costs, in naira, with no hidden fees
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-ink-muted">
              Three paid plans and a free one that keeps working. You are charged
              for the size of your team and your catalogue — never per transaction,
              never per dispatch, and never in dollars.
            </p>
            <p className="mt-4 max-w-2xl text-base leading-7 text-ink-muted">
              Every price below is the price charged. There are no setup fees, no
              per-user charges, no add-ons that appear at checkout, and no
              currency conversion to absorb — a naira subscription should not
              become a dollar subscription when the naira moves.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/login?mode=signup"
                className="inline-flex h-11 items-center rounded-control bg-brand px-5 text-sm font-medium text-white transition-colors hover:bg-brand-hover"
              >
                Start 14-day free trial
              </Link>
              <a
                href={whatsappLink(PRIMARY_PHONE, "Hi Transaxis, I'd like to talk about pricing.")}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-11 items-center rounded-control border border-line-strong bg-surface px-5 text-sm font-medium text-ink transition-colors hover:bg-sunken"
              >
                Ask about pricing
              </a>
            </div>
            <p className="mt-4 text-sm text-ink-muted">
              No card required to start. Payments are processed by Paystack.
            </p>
          </Reveal>
        </section>

        {/* The price table */}
        <section
          className="border-y border-line bg-surface"
          aria-labelledby="price-table-heading"
        >
          <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20">
            <Reveal>
              <h2
                id="price-table-heading"
                className="max-w-2xl text-3xl font-semibold leading-tight tracking-[-0.01em]"
              >
                Plans and billing cycles
              </h2>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-muted">
                Pay monthly, quarterly or yearly. The longer cycle costs less and
                nothing changes about the product.
              </p>
            </Reveal>
            <Reveal delay={0.05} className="mt-10">
              <PricingTable />
            </Reveal>
            <Reveal delay={0.05} className="mt-8">
              <DispatchCeilingNote />
            </Reveal>
          </div>
        </section>

        {/* The free plan */}
        <section
          className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20"
          aria-labelledby="free-plan-heading"
        >
          <Reveal>
            <h2
              id="free-plan-heading"
              className="max-w-2xl text-3xl font-semibold leading-tight tracking-[-0.01em]"
            >
              And one that costs nothing
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-muted">
              The free plan is not a trial with the features removed. It is a
              smaller product that stays usable, so a business that outgrows it
              has a reason to upgrade rather than a cliff to fall off.
            </p>
          </Reveal>
          <Reveal delay={0.05} className="mt-10">
            <FreePlanCard />
          </Reveal>
        </section>

        {/* The full comparison */}
        <section
          className="border-y border-line bg-surface"
          aria-labelledby="comparison-heading"
        >
          <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20">
            <Reveal>
              <h2
                id="comparison-heading"
                className="max-w-2xl text-3xl font-semibold leading-tight tracking-[-0.01em]"
              >
                Everything side by side
              </h2>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-muted">
                The ceilings that actually decide which plan you need. A dispatch
                is one van run, counted per calendar month.
              </p>
            </Reveal>
            <Reveal delay={0.05} className="mt-10">
              <PlanComparisonTable />
            </Reveal>
          </div>
        </section>

        {/* What every plan includes */}
        <section
          className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20"
          aria-labelledby="included-heading"
        >
          <Reveal>
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-brand">
              On every plan
            </p>
            <h2
              id="included-heading"
              className="mt-4 max-w-2xl text-3xl font-semibold leading-tight tracking-[-0.01em]"
            >
              What does not change when you upgrade
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-muted">
              The free plan already has these. Paying for more capacity is not a
              ticket to the good parts of the product.
            </p>
          </Reveal>
          <Reveal delay={0.05} className="mt-10">
            <ul className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
              {[
                "Multi-warehouse stock, tracked per location rather than pooled",
                "Stock movements recorded in a ledger, attributed to a person",
                "Dispatch lifecycle: created, assigned, in transit, delivered-pending, delivered",
                "Photo proof of delivery captured at the doorstep",
                "Office-only confirmation — a driver cannot close their own run",
                "Roles for owner, manager, warehouse staff and drivers",
                "Low-stock alerts computed from the live figure, not a stale list",
                "Stocktaking that compares what you counted against what the system believes",
                "An audit trail of who did what, and when",
                "CSV catalogue import",
                "Runs on the phones your team already carries, with no app store",
                "Row-level security, so one business cannot see another's data",
              ].map((item) => (
                <li key={item} className="flex gap-2.5 text-sm leading-6 text-ink-muted">
                  <Check size={16} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </Reveal>
        </section>

        {/* Honest limits — the same policy the two solution pages follow. */}
        <section
          className="border-y border-line bg-surface"
          aria-labelledby="limits-heading"
        >
          <div className="mx-auto grid max-w-[1200px] gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[0.85fr_1.15fr] lg:py-20">
            <Reveal>
              <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-brand">
                Straight answers
              </p>
              <h2
                id="limits-heading"
                className="mt-4 max-w-sm text-3xl font-semibold leading-tight tracking-[-0.01em]"
              >
                What Transaxis is not
              </h2>
            </Reveal>
            <Reveal delay={0.05}>
              <ul className="space-y-4 text-sm leading-7 text-ink-muted">
                {[
                  "Batch, lot or expiry tracking is not supported yet. Stock is tracked by SKU, quantity, reorder level and warehouse.",
                  "Van sales and field order capture are out of scope. Dispatches are created in the office, not sold from the van.",
                  "There is no accounting, invoicing or payroll module.",
                  "It is not an offline-first app. Saving a change needs a connection, so a dispatch cannot be closed in a basement with no signal.",
                  "There is no public API and no custom reporting builder yet.",
                ].map((item) => (
                  <li key={item} className="flex gap-3">
                    <span
                      aria-hidden="true"
                      className="mt-2.5 size-1.5 shrink-0 rounded-full bg-ink-faint"
                    />
                    <span>{item}</span>
                  </li>
                ))}
                <li className="pt-2 text-ink-muted">
                  If one of those is the reason you are looking, it is better to
                  know now than in month two.{" "}
                  <a
                    href={whatsappLink(PRIMARY_PHONE, "Hi Transaxis, I need to know whether you support…")}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-brand hover:underline"
                  >
                    Ask us on WhatsApp
                  </a>{" "}
                  and we will tell you straight.
                </li>
              </ul>
            </Reveal>
          </div>
        </section>

        <FaqSection items={FAQ} heading="Pricing questions, answered plainly" />

        {/* Contact — the same two numbers everywhere else on the site. */}
        <section
          className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20"
          aria-labelledby="pricing-contact-heading"
        >
          <Reveal>
            <div className="rounded-card border border-line bg-surface p-6 ring-1 ring-black/[0.02]">
              <h2
                id="pricing-contact-heading"
                className="text-lg font-medium text-ink"
              >
                Would rather talk it through?
              </h2>
              <p className="mt-2 text-sm leading-6 text-ink-muted">
                We are in Abuja and we answer our own phones. Standard starts at{" "}
                {standardMonthly} a month, and there is no card needed to try it.
              </p>
              <ul className="mt-4 space-y-1.5 text-sm text-ink-muted">
                {CONTACT_PHONES.map((phone) => (
                  <li key={phone.tel}>
                    Phone:{" "}
                    <a
                      className="text-brand hover:underline"
                      href={`tel:${phone.tel}`}
                    >
                      {phone.display}
                    </a>
                  </li>
                ))}
                <li>
                  WhatsApp:{" "}
                  {CONTACT_PHONES.map((phone, index) => (
                    <span key={phone.tel}>
                      {index > 0 && <span className="text-ink-faint">, </span>}
                      <a
                        className="text-brand hover:underline"
                        href={whatsappLink(phone, WHATSAPP_DEFAULT_MESSAGE)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {phone.display}
                      </a>
                    </span>
                  ))}
                </li>
                <li>
                  Email:{" "}
                  <a
                    className="text-brand hover:underline"
                    href="mailto:transaxis6.ng@gmail.com?subject=Transaxis%20pricing%20question"
                  >
                    transaxis6.ng@gmail.com
                  </a>
                </li>
                <li className="pt-1 text-ink-faint">
                  Founded {FOUNDING_MONTH} in Abuja, Nigeria.
                </li>
              </ul>
            </div>
          </Reveal>
        </section>

        <CtaBand
          heading="Start on the free plan. Move up when you need to."
          subheading="Run a real dispatch through it before you spend anything — the 14-day demo is Standard, with no card required."
          related={{
            href: "/inventory-software-nigeria",
            label: "Inventory software for Nigerian warehouses",
          }}
        />
      </main>
    </>
  );
}
