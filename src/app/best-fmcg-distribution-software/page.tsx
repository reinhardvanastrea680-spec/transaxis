import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Reveal } from "@/components/ui/reveal";
import { JsonLd } from "@/components/json-ld";
import { FaqSection } from "@/components/marketing/faq-section";
import { CtaBand } from "@/components/marketing/cta-band";
import {
  ComparisonDisclosure,
  ComparisonTable,
  ListicleRanking,
  type ComparisonRow,
  type ListicleEntry,
} from "@/components/marketing/comparison-listicle";
import {
  breadcrumbSchema,
  faqPageSchema,
  itemListSchema,
  pageMetadata,
} from "@/lib/seo";

const TITLE = "Best FMCG Distribution Software in Nigeria";
const DESCRIPTION =
  "Five distribution tools for Nigerian FMCG distributors, compared on naira pricing, van dispatch, proof of delivery and multi-depot stock. Updated November 2026.";

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: "/best-fmcg-distribution-software",
});

/** The date competitor pricing was last checked against the vendors' own pages. */
const CHECKED_ON = "29 November 2026";

const ENTRIES: ListicleEntry[] = [
  {
    rank: 1,
    name: "Transaxis",
    href: "/fmcg-distribution-software",
    isOurs: true,
    tagline:
      "Distributor-specific software where stock, vans, drivers and proof of delivery are one workflow rather than four tabs.",
    bestFor:
      "FMCG distributors running one to several van loads a day, who need the day to reconcile without a WhatsApp thread.",
    price: "From ₦35,000 a month",
    priceNote:
      "Standard is ₦35,000/month for 150 dispatches, five staff and two warehouses. Pro is ₦60,000 and Max is ₦85,000, both with no dispatch ceiling. Quarterly saves 10%, yearly 20%. Free plan and 14-day trial, no card required.",
    highlights: [
      "A dispatch is created against a vehicle, a driver and a warehouse",
      "Stock leaves the warehouse at pickup, not at delivery, and the movement is attributed to whoever loaded it",
      "Photo proof of delivery captured at the doorstep, confirmed by the office — a driver cannot close their own run",
      "Stock tracked per depot, so a transfer between depots is two movements, both logged",
      "Drivers see only their own runs, on the phone they already carry",
      "Low-stock alerts computed from the live per-depot figure, so a fast mover flags before it hits zero",
    ],
    drawback:
      "Batch and expiry tracking is not supported yet — stock is tracked by SKU, quantity, reorder level and warehouse. Dispatches are created in the office, so it is not a van-sales or field order-capture system.",
  },
  {
    rank: 2,
    name: "FleetRails",
    href: "https://fleetrails.com/",
    tagline:
      "A broad logistics platform — dispatch, live tracking, warehousing, rider payouts — priced in naira with every module on every plan.",
    bestFor:
      "Distribution businesses that want warehousing and dispatch in one place and will grow into rider payouts and HR.",
    price: "From ₦0 — Starter ₦5,000 a month",
    priceNote:
      "Free is ₦0/month with 2 users, 100 orders and 2 riders. Starter is ₦5,000/month with 10 users, 1,000 orders and 10 riders. Pro is ₦15,000/month with 50 users, 10,000 orders and 50 riders. Annual billing gives two months free.",
    highlights: [
      "Every module on every plan — plans change limits, never features",
      "Warehousing live on all plans: inventory ledger, receiving, cycle counts and slotting",
      "Dispatch board, live tracking on a map and a branded customer tracking page",
      "Rider app with proof of delivery that works on cheap Android phones",
      "Rider earnings and payouts, wallets and settlement in one ledger",
      "WhatsApp, SMS and email updates to customers",
    ],
    drawback:
      "The free plan is thin — 2 users, 100 orders and 2 riders — so a real operation needs Starter at ₦5,000 plus per-order volume. It is order-and-rider led, so the inventory side is a ledger rather than a stock-control product with reorder levels.",
  },
  {
    rank: 3,
    name: "InkeepX",
    href: "https://inkeepx.com/",
    tagline:
      "The strongest counter and stock system on this list, with naira pricing and a free tier that stays free.",
    bestFor:
      "Distributors with a retail counter or shop front alongside the depot, where checkout matters as much as the yard.",
    price: "From ₦0 — paid plans from ₦5,000 a month",
    priceNote:
      "Free, Starter ₦5,000, Growth ₦10,000, Professional ₦15,000, Scale ₦30,000, Enterprise ₦50,000, Enterprise Plus ₦100,000 and Unlimited ₦200,000 per month. Quarterly saves 5%, yearly 10%.",
    highlights: [
      "Real-time stock across multiple store locations with low-stock alerts",
      "Works offline through a downloadable offline app for the counter",
      "Role management so staff cannot edit stock or view financials they should not see",
      "Customer credit accounts and loyalty built in — useful for trade customers",
      "Cheapest credible entry point, at ₦0 or ₦5,000 a month",
    ],
    drawback:
      "It has no dispatch management and no proof of delivery, which is precisely what a distributor running vans needs. Multi-store stock and multi-depot stock are also not the same thing.",
  },
  {
    rank: 4,
    name: "Zoho Inventory",
    href: "https://www.zoho.com/inventory/",
    tagline:
      "The most capable stock engine here, with batch tracking and accounting integration, at a dollar-denominated price.",
    bestFor:
      "Distributors selling through e-commerce channels as well as through vans, who already run Zoho Books.",
    price: "From US$29 per organisation a month",
    priceNote:
      "Free plan covers 50 orders a month and 1 user. Standard is $29/month billed annually (500 orders, 3 users, 2 locations), Premium $79 with batch and serial tracking, Plus $129 and Enterprise $249. Add-ons are charged for extra users, orders and locations. Prices exclude local taxes.",
    highlights: [
      "Batch tracking, serial numbers and unit-of-measure conversion on the upper tiers",
      "Vendor portal for trade suppliers and automated reorder points",
      "Deep Zoho Books integration, so stock and accounts agree",
      "Shipment tracking, carrier rates and shipping labels",
      "Dropshipping, back-ordering and composite items",
    ],
    drawback:
      "Billed in dollars, so a naira devaluation lands on the subscription. There is no van dispatch workflow and no driver-facing proof of delivery — it is an order-fulfilment system, not a distribution-floor system.",
  },
  {
    rank: 5,
    name: "Simplebks",
    href: "https://simplebks.com/",
    tagline:
      "Accounting-led software with a strong offline story and naira pricing, aimed at Nigerian SMEs.",
    bestFor:
      "Distributors whose biggest pain is the reconciliation at month end rather than the yard on any given day.",
    price: "From ₦0 — Basic at ₦8,333 a month",
    priceNote:
      "Free forever with up to 10 invoices a month (services only). Basic is ₦8,333 a month, billed ₦100,000 a year.",
    highlights: [
      "Accounting, POS, invoicing and inventory in one system",
      "An approved till keeps selling for up to 24 hours with no connection, then syncs itself",
      "Priced and billed in naira",
      "14-day trial, no card required",
    ],
    drawback:
      "Offline selling is an Enterprise-plan feature, so the cheaper tiers stop when the network does. There is no dispatch management, no drivers and no proof of delivery — it is a till, not a yard.",
  },
];

const COMPARISON_ROWS: ComparisonRow[] = [
  {
    label: "Starting monthly price",
    cells: ["₦35,000", "₦5,000", "₦0", "US$29", "₦0"],
  },
  {
    label: "Priced in naira",
    cells: [true, true, true, false, true],
  },
  {
    label: "Multi-depot stock",
    cells: [true, true, true, true, true],
  },
  {
    label: "Van dispatch management",
    cells: [true, true, false, false, false],
  },
  {
    label: "Photo proof of delivery",
    cells: [true, true, false, false, false],
  },
  {
    label: "Driver-facing mobile app",
    cells: [true, true, false, false, false],
  },
  {
    label: "Batch / expiry tracking",
    cells: [false, false, false, "Premium up", false],
  },
  {
    label: "Works offline",
    cells: [false, false, true, false, "Enterprise only"],
  },
  {
    label: "Accounting integration",
    cells: [false, "partial", false, true, true],
  },
];

const FAQ = [
  {
    q: "What is the best FMCG distribution software in Nigeria?",
    a: "For a distributor whose main problem is vans that do not reconcile, Transaxis is the strongest fit on this list: stock, dispatch, drivers and photo proof of delivery are one workflow, and the office confirms delivery rather than the driver. If you are also running a retail counter and want accounting and stock together, InkeepX or Simplebks are cheaper. If you sell on e-commerce and already use Zoho Books, Zoho Inventory integrates better than anything else here.",
  },
  {
    q: "How much does FMCG distribution software cost in Nigeria?",
    a: "Distributor-grade tools start around ₦5,000 a month if you only need stock and a dispatch board (FleetRails Starter). If you want the full reconciliation workflow — photo proof of delivery, office confirmation and per-depot stock — expect ₦35,000 to ₦85,000 a month. The gap between those two numbers is the cost of the delivery-dispute problem not being solved.",
  },
  {
    q: "Do I need software that works offline?",
    a: "It depends on where the work happens. In a depot or shop counter, offline support matters a great deal — InkeepX and Simplebks both have it, and FleetRails' rider app is built for cheap Android phones in poor signal. For a driver taking a photo of a delivery, an offline queue is less useful because the photo is what closes the run, so a connection is needed at that moment.",
  },
  {
    q: "Why does my dispatch and my stock never agree?",
    a: "Almost always because the dispatch records the sale and the stock records the movement, and the two are updated by different people at different times. The fix is to make the load reduction happen at pickup against a named vehicle and driver, and to require photo proof plus an office confirmation before a run counts as delivered. That way the number of vans out and the number of confirmed deliveries are the same number, or the gap is attached to a named run.",
  },
  {
    q: "Should I buy an ERP instead?",
    a: "An ERP is the right answer if you need accounting, manufacturing or a multi-country operation — you will pay in implementation and consultant fees, and expect months before anyone uses it. If your problem is that vans do not reconcile and stock is not per-depot, that is a dispatch problem, and an ERP does not solve it without being configured to.",
  },
  {
    q: "Can one system do both the counter and the vans?",
    a: "Most cannot, which is why they appear as separate products on this list. Transaxis covers the warehouse and the van in one system, and InkeepX covers the counter very well. FleetRails covers dispatch, warehousing and payouts, but as a ledger rather than a stock-control product with reorder levels. Whichever you pick, check that your depot stock and your counter stock are the same number — a pooled total is how shrinkage hides.",
  },
  {
    q: "Is it worth paying for a dedicated tool rather than a spreadsheet?",
    a: "A spreadsheet is fine until the first delivery dispute. At that point you need to know what was on a specific van on a specific day, who loaded it and what the retailer says — and a spreadsheet cannot answer that in under an hour. The honest version: if you run fewer than about five vans a day and the owner handles reconciliation personally, a spreadsheet plus a shared drive may genuinely be enough.",
  },
];

export default function BestFmcgDistributionSoftwarePage() {
  const products = ENTRIES.map((entry) => ({
    name: entry.name,
    href: entry.href,
    isOurs: entry.isOurs,
  }));

  return (
    <>
      <JsonLd
        data={[
          breadcrumbSchema([
            { name: "Home", path: "/" },
            { name: "Best FMCG distribution software" },
          ]),
          faqPageSchema(FAQ),
          itemListSchema(
            ENTRIES.map((entry) => ({
              name: entry.name,
              url: entry.href.startsWith("/")
                ? `https://transaxis.com.ng${entry.href}`
                : entry.href,
            })),
            "Best FMCG distribution software in Nigeria",
          ),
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
            <li className="text-ink-muted">Best FMCG distribution software</li>
          </ol>
        </nav>

        <section className="mx-auto max-w-[1200px] px-5 pb-14 pt-10 sm:px-8 lg:pb-16">
          <Reveal>
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-brand">
              Updated {CHECKED_ON}
            </p>
            <h1 className="mt-5 max-w-3xl text-[clamp(2.25rem,5vw,3.5rem)] font-semibold leading-[1.05] tracking-[-0.02em]">
              Best FMCG distribution software in Nigeria
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-ink-muted">
              Five tools that Nigerian FMCG distributors can actually buy,
              compared on the things that decide a distribution month: stock per
              depot, vans on the road, proof at the door, and what it costs in
              naira.
            </p>
            <p className="mt-4 max-w-2xl text-base leading-7 text-ink-muted">
              Distribution margins are thin enough that the shortage is the
              business. A van that leaves with 240 cases and returns with 231
              sold is not a rounding error — it is the difference between a good
              month and a flat one. The tool you pick has to make that gap
              visible on the day it happens, not at month end.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/fmcg-distribution-software"
                className="inline-flex h-11 items-center rounded-control bg-brand px-5 text-sm font-medium text-white transition-colors hover:bg-brand-hover"
              >
                Transaxis for FMCG distributors
              </Link>
              <Link
                href="/pricing"
                className="inline-flex h-11 items-center rounded-control border border-line-strong bg-surface px-5 text-sm font-medium text-ink transition-colors hover:bg-sunken"
              >
                See pricing
              </Link>
            </div>
          </Reveal>
        </section>

        <ListicleRanking
          entries={ENTRIES}
          heading="The five, ranked"
          subheading="Ordered by how closely each product fits FMCG distribution — stock, vans, drivers and reconciliation. Every price was taken from the vendor's own published pricing page on the date at the top of this article."
        />

        <ComparisonTable products={products} rows={COMPARISON_ROWS} />

        <ComparisonDisclosure checkedOn={CHECKED_ON} />

        <FaqSection
          items={FAQ}
          heading="Questions FMCG distributors ask before buying software"
        />

        <CtaBand
          heading="Find the nine cases."
          subheading="Run one van on it for a week and compare the reconciliation to how you do it now. No card required."
          related={{
            href: "/best-dispatch-software-nigerian-logistics",
            label: "Best dispatch software for Nigerian logistics",
          }}
        />
      </main>
    </>
  );
}
