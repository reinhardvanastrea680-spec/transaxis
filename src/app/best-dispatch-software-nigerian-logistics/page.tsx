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

const TITLE = "Best Dispatch Software for Nigerian Logistics";
const DESCRIPTION =
  "Six dispatch tools compared on naira pricing, proof of delivery, driver apps and route planning. Includes Nigerian vendors and global ones priced in dollars. Updated November 2026.";

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: "/best-dispatch-software-nigerian-logistics",
});

/** The date competitor pricing was last checked against the vendors' own pages. */
const CHECKED_ON = "29 November 2026";

const ENTRIES: ListicleEntry[] = [
  {
    rank: 1,
    name: "Transaxis",
    href: "/dispatch-software-nigeria",
    isOurs: true,
    tagline:
      "Dispatch software where the delivery is confirmed by the office, not the driver — and the stock it left behind stays attached to the run.",
    bestFor:
      "Logistics teams whose problem is disputed deliveries and unreconciled stock rather than route planning.",
    price: "From ₦35,000 a month",
    priceNote:
      "Standard is ₦35,000/month for 150 dispatches, five staff and two warehouses. Pro is ₦60,000 and Max is ₦85,000, both with no dispatch ceiling. Quarterly saves 10%, yearly 20%. Free plan and 14-day trial, no card required.",
    highlights: [
      "Photo proof of delivery captured at the doorstep — and office-only confirmation, which the server enforces",
      "A dispatch is bound to a vehicle, a driver and a warehouse, so the run and the stock movement are the same record",
      "Stock leaves the warehouse at pickup, attributed to whoever loaded it",
      "Drivers see only their own runs, on the phones they already carry",
      "Every transition is logged against a named person, and the history survives someone leaving",
      "Role-based views for owner, manager, warehouse staff and driver",
    ],
    drawback:
      "Route optimisation, distance pricing and fuel tracking are not built yet, and it needs a connection to save changes — so it is not an offline-first app and not a route-planning tool.",
  },
  {
    rank: 2,
    name: "FleetRails",
    href: "https://fleetrails.com/",
    tagline:
      "The broadest Nigerian logistics platform on this list: dispatch, live tracking, warehousing, rider payouts and HR, every module on every plan.",
    bestFor:
      "Operations that want dispatch today and rider payouts, wallets and payroll in eighteen months.",
    price: "From ₦0 — Starter ₦5,000 a month",
    priceNote:
      "Free is ₦0/month with 2 users, 100 orders and 2 riders. Starter is ₦5,000/month with 10 users, 1,000 orders and 10 riders. Pro is ₦15,000/month with 50 users, 10,000 orders and 50 riders. Annual billing gives two months free.",
    highlights: [
      "Dispatch board to create, assign and re-plan shipments",
      "Live tracking on a map and a branded customer tracking page, so you stop answering 'where is my order?'",
      "Rider app with proof of delivery, built for cheap Android phones",
      "Warehousing on every plan — inventory ledger, receiving, cycle counts, slotting",
      "Rider earnings and payouts, wallets and settlement, HR and payroll",
      "Fully naira-priced, with an isolated workspace per company",
    ],
    drawback:
      "The free plan is 2 users, 100 orders and 2 riders, so a working operation is on Starter at ₦5,000 and above. It is order-and-rider led, so stock is a ledger rather than stock control with reorder levels and per-warehouse attribution.",
  },
  {
    rank: 3,
    name: "Dashspid",
    href: "https://www.dashspid.com/",
    tagline:
      "Dispatch built around how Nigerian couriers actually take work — a branded ordering page and a WhatsApp bot that never sleeps.",
    bestFor:
      "Courier and delivery companies whose orders arrive by WhatsApp and need pricing and collecting without a human.",
    price: "From ₦0 — Rider at ₦4,999 a month",
    priceNote:
      "Free forever with up to 30 orders a month and 1 team member. Rider is ₦4,999/month with up to 250 orders a month. Growth is ₦8,999/month with up to 750 orders a month and 5 team members. Enterprise is quoted. Quarterly billing saves about 17%.",
    highlights: [
      "Branded ordering page where customers pick up, drop off and get a price instantly",
      "WhatsApp bot that collects order details, quotes a price and confirms bookings at any hour",
      "Zone-based instant pricing — set the rates once and every order prices itself",
      "Missed and abandoned order alerts, plus a daily WhatsApp report",
      "Order tracking status page and customer notifications",
      "Naira-priced with a free tier and no card required",
    ],
    drawback:
      "It is built for courier and last-mile delivery, not warehouse stock, so it does not track what is in the depot or reduce it when a load leaves. The Rider tier is a single team member, which means it is a one-person operation until Growth.",
  },
  {
    rank: 4,
    name: "Fleetroot",
    href: "https://www.fleetroot.com/",
    tagline:
      "The most capable global platform here — real-time fleet visibility, routing and API-driven automation — priced in dollars.",
    bestFor:
      "Larger fleets that need route optimisation, webhooks and a real API, and can absorb a dollar-denominated bill.",
    price: "From US$79 per month",
    priceNote:
      "Business Starter is $79/month billed yearly for 800 tasks a month, Business Standard $169 for 2,000 tasks and Business Growth $429 for 6,000 tasks. Extra tasks are $0.15, $0.12 and $0.10 respectively. Riders are unlimited on every plan. 14-day free trial.",
    highlights: [
      "Real-time tracking of vehicles, drivers and devices",
      "Route optimisation and a route planner for up to 500 stops, on the upper tiers",
      "Proof of pick-up and delivery built into the rider app",
      "Standard webhook and API, plus an advanced webhook engine",
      "Automated dispatch, order pooling and an e-commerce connector layer",
      "Merchant portal and a branded customer app and dashboard",
    ],
    drawback:
      "Priced in US dollars, so a naira devaluation lands straight on the cost. Charging is per task, which means a busy operation has to watch overage carefully. It is also fleet-first: it does not know what is in your warehouse.",
  },
  {
    rank: 5,
    name: "Goflexnow",
    href: "https://goflexnow.com/",
    tagline:
      "A Nigerian platform connecting senders, riders and logistics operators, with the payments side handled in the same place.",
    bestFor:
      "Businesses that need riders, logistics partners and payment collection handled together rather than separately.",
    price: "Priced on request",
    priceNote:
      "Published pricing is not available on the public site; you have to contact the team for a quote.",
    highlights: [
      "Connects senders, riders and logistics operators in one platform",
      "Built around the Nigerian market and naira settlement",
      "Handles daily payments alongside the movement of goods",
      "Positioned for both individual senders and logistics businesses",
    ],
    drawback:
      "There is no published price, so you cannot compare it against anything else on this list without a sales conversation. Public detail on the product is thin, so you will be evaluating on a demo rather than on documentation.",
  },
  {
    rank: 6,
    name: "Zoho Inventory",
    href: "https://www.zoho.com/inventory/",
    tagline:
      "Not a dispatch tool, but the standard choice when 'dispatch' actually means shipping an order to a customer.",
    bestFor:
      "E-commerce businesses fulfilling orders, where 'dispatch' means picking, packing and handing to a carrier.",
    price: "From US$29 per organisation a month",
    priceNote:
      "Free plan covers 50 orders a month and 1 user. Standard is $29/month billed annually (500 orders, 3 users, 2 locations), Premium $79, Plus $129 and Enterprise $249. Add-ons are charged for extra users, orders and locations. Prices exclude local taxes.",
    highlights: [
      "Shipment tracking, carrier rates and shipping labels",
      "Direct integrations with DHL, UPS, FedEx and other carriers",
      "Packing and shipping workflows with partial and back-order handling",
      "Batch and serial tracking on the upper tiers",
      "Deep integration with Zoho Books for accounting",
    ],
    drawback:
      "It fulfils orders to customers; it does not manage your own vans, drivers or vehicles, and there is no driver-facing proof of delivery. It is also priced in dollars, which is a live cost at a rate of about ₦1,350 to the dollar.",
  },
];

const COMPARISON_ROWS: ComparisonRow[] = [
  {
    label: "Starting monthly price",
    cells: ["₦35,000", "₦5,000", "₦4,999", "US$79", "On request", "US$29"],
  },
  {
    label: "Priced in naira",
    cells: [true, true, true, false, true, false],
  },
  {
    label: "Proof of delivery",
    cells: [true, true, "partial", true, true, false],
  },
  {
    label: "Driver / rider mobile app",
    cells: [true, true, "partial", true, true, false],
  },
  {
    label: "Live tracking on a map",
    cells: [false, true, "partial", true, true, false],
  },
  {
    label: "Route optimisation",
    cells: [false, false, false, true, false, false],
  },
  {
    label: "Warehouse stock control",
    cells: [true, true, false, false, false, true],
  },
  {
    label: "Office confirms delivery",
    cells: [true, false, false, false, false, false],
  },
  {
    label: "WhatsApp ordering bot",
    cells: [false, false, true, false, false, false],
  },
  {
    label: "API and webhooks",
    cells: [false, false, false, true, false, true],
  },
];

const FAQ = [
  {
    q: "What is the best dispatch software for Nigerian logistics?",
    a: "For a company running its own vans and whose problem is disputed deliveries, Transaxis is the best fit: proof of delivery is a photo taken at the door, the office confirms it, and the dispatch stays bound to the stock movement that loaded it. If you need live tracking, route optimisation and a real API and can absorb a dollar bill, Fleetroot is the most capable. If your orders arrive by WhatsApp, Dashspid handles that natively.",
  },
  {
    q: "How much does dispatch software cost in Nigeria?",
    a: "Naira-priced tools run from ₦5,000 a month (FleetRails Starter) and ₦4,999 (Dashspid Rider), while Transaxis starts at ₦35,000 because it includes warehouse stock and the full delivery workflow. Global platforms priced in dollars start at US$79 a month for Fleetroot and US$29 for Zoho Inventory, which at roughly ₦1,350 to the dollar is about ₦107,000 and ₦39,000 respectively.",
  },
  {
    q: "What is proof of delivery and why does it matter?",
    a: "It is evidence that a delivery actually happened at the delivery point — usually a photo, sometimes a signature. It matters because the alternative is a disagreement, and the disagreement is settled by seniority rather than by fact. The stronger version, which Transaxis and Fleetroot both do, is that the proof is sent by the driver but confirmed by the office, so the person with an interest in the delivery being recorded cannot be the person who records it.",
  },
  {
    q: "Should I choose software priced in naira or in dollars?",
    a: "For most Nigerian operators, naira. A dollar plan looks cheap until the naira moves, and then the subscription price changes without you deciding anything. Naira-priced tools also tend to be built around local conditions — offline support, WhatsApp integration, naira settlement. The exception is if you specifically need Fleetroot's API, webhooks or route optimisation, because the alternatives that offer them are enterprise-priced anyway.",
  },
  {
    q: "Do I need route optimisation?",
    a: "Only if you have enough vans that the order of the stops genuinely costs you money. Most Nigerian distributors running one to several vans gain more from a reliable record of what left the yard than from a marginally better route. Transaxis does not do route planning; Fleetroot does, as an add-on on its upper tiers.",
  },
  {
    q: "Can dispatch software handle my warehouse stock too?",
    a: "Transaxis does — the dispatch and the stock movement are the same record, so a load that leaves is the stock that left. FleetRails covers warehousing as well, though as a ledger rather than stock control with reorder levels. Dashspid, Goflexnow and Fleetroot are dispatch and delivery products and do not know what is on your shelves.",
  },
  {
    q: "Is a WhatsApp-based dispatch tool enough?",
    a: "For a courier company taking orders from customers, it can be — Dashspid's bot handles quoting and booking without a human. For a distributor dispatching vans out of a warehouse, no: the order is not the hard part, it is knowing what was loaded, who loaded it and whether it arrived. That is a stock-and-accountability problem, and a chat thread is not a record.",
  },
];

export default function BestDispatchSoftwareNigerianLogisticsPage() {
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
            { name: "Best dispatch software for Nigerian logistics" },
          ]),
          faqPageSchema(FAQ),
          itemListSchema(
            ENTRIES.map((entry) => ({
              name: entry.name,
              url: entry.href.startsWith("/")
                ? `https://transaxis.com.ng${entry.href}`
                : entry.href,
            })),
            "Best dispatch software for Nigerian logistics",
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
            <li className="text-ink-muted">Best dispatch software for Nigerian logistics</li>
          </ol>
        </nav>

        <section className="mx-auto max-w-[1200px] px-5 pb-14 pt-10 sm:px-8 lg:pb-16">
          <Reveal>
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-brand">
              Updated {CHECKED_ON}
            </p>
            <h1 className="mt-5 max-w-3xl text-[clamp(2.25rem,5vw,3.5rem)] font-semibold leading-[1.05] tracking-[-0.02em]">
              Best dispatch software for Nigerian logistics
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-ink-muted">
              Six tools that can run deliveries in Nigeria, compared on what
              actually decides whether a delivery can be proved: the price in
              naira, the proof at the door, what the driver sees on their phone,
              and whether the stock it left behind is still tied to the run.
            </p>
            <p className="mt-4 max-w-2xl text-base leading-7 text-ink-muted">
              Most delivery disputes in Nigeria are not about the product. They
              are about what left the building. The right dispatch software does
              not just track parcels — it makes the load, the van, the driver
              and the photograph at the door one record that cannot be quietly
              edited by the person with an interest in it.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/dispatch-software-nigeria"
                className="inline-flex h-11 items-center rounded-control bg-brand px-5 text-sm font-medium text-white transition-colors hover:bg-brand-hover"
              >
                Transaxis for logistics teams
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
          heading="The six, ranked"
          subheading="Ordered by how closely each product fits running deliveries with your own vans and drivers in Nigeria. Every published price was taken from the vendor's own pricing page on the date at the top of this article."
        />

        <ComparisonTable products={products} rows={COMPARISON_ROWS} />

        <ComparisonDisclosure checkedOn={CHECKED_ON} />

        <FaqSection
          items={FAQ}
          heading="Questions about dispatch software for Nigerian logistics teams"
        />

        <CtaBand
          heading="Settle it with a photograph."
          subheading="Run one van on it for a week and compare the reconciliation to how you do it now. No card required."
          related={{
            href: "/best-inventory-software-nigeria-2026",
            label: "Best inventory software in Nigeria 2026",
          }}
        />
      </main>
    </>
  );
}
