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

const TITLE = "Best Inventory Software in Nigeria 2026";
const DESCRIPTION =
  "Seven inventory tools for Nigerian warehouses, compared on price, offline support, multi-warehouse stock and whether the dispatch side is covered. Updated November 2026.";

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: "/best-inventory-software-nigeria-2026",
});

/** The date competitor pricing was last checked against the vendors' own pages. */
const CHECKED_ON = "29 November 2026";

const ENTRIES: ListicleEntry[] = [
  {
    rank: 1,
    name: "Transaxis",
    href: "/inventory-software-nigeria",
    isOurs: true,
    tagline:
      "Inventory and dispatch in one system, priced in naira, built around warehouses rather than shop counters.",
    bestFor:
      "Nigerian distributors and wholesalers who need stock control and van dispatch to talk to each other.",
    price: "From ₦35,000 a month",
    priceNote:
      "Standard is ₦35,000/month, Pro ₦60,000, Max ₦85,000. Quarterly saves 10%, yearly 20%. Free plan and a 14-day trial, no card required.",
    highlights: [
      "Multi-warehouse stock tracked per location, not pooled into one number",
      "Stock movements recorded in a ledger, attributed to a named person",
      "Dispatch lifecycle with photo proof of delivery and office-only confirmation",
      "Low-stock alerts computed from the live figure",
      "Stocktaking that compares your count against what the system believes",
      "CSV catalogue import; exports on Pro and Max",
    ],
    drawback:
      "Needs a connection to save changes, and there is no batch or expiry tracking yet — stock is tracked by SKU, quantity, reorder level and warehouse.",
  },
  {
    rank: 2,
    name: "InkeepX",
    href: "https://inkeepx.com/",
    tagline:
      "Naira-priced POS and inventory for retail businesses, with a genuinely free tier and offline support.",
    bestFor:
      "Supermarkets, pharmacies, boutiques and retail chains that need checkout and stock in one place.",
    price: "From ₦0 — paid plans from ₦5,000 a month",
    priceNote:
      "Free, Starter ₦5,000, Growth ₦10,000, Professional ₦15,000, Scale ₦30,000, Enterprise ₦50,000, Enterprise Plus ₦100,000 and Unlimited ₦200,000 per month. Quarterly saves 5%, yearly 10%.",
    highlights: [
      "Free tier that stays free: 50 products, 1 store, 100 transactions a month",
      "Real-time stock across multiple store locations with low-stock alerts",
      "Works offline — a downloadable offline app for the counter",
      "Role management and product imports from Professional upwards",
      "Built for supermarkets, pharmacies, hotels and electronics retail",
    ],
    drawback:
      "It is a point-of-sale system first. There is no dispatch management with proof of delivery, so a distributor running vans needs a second tool.",
  },
  {
    rank: 3,
    name: "MyTreda",
    href: "https://mytreda.com/",
    tagline:
      "The cheapest credible option here, aimed at market traders, with offline mode and WhatsApp reporting.",
    bestFor:
      "Single-shop traders and small provisions businesses that need sales and debt records on a phone.",
    price: "From ₦2,500 a month",
    priceNote:
      "Starter is ₦2,500/month for up to 3 team members, 100 products and 1 location. Pro is ₦5,000/month with unlimited team, products and locations. Enterprise is quoted. 7-day free trial.",
    highlights: [
      "Cheapest paid tier on this list by a wide margin",
      "Offline mode for market and NEPA outage conditions",
      "Debt tracking and customer credit limits, with daily WhatsApp sales reports",
      "No card needed to sign up; cancel anytime",
      "A registered Nigerian company, and support over WhatsApp",
    ],
    drawback:
      "Built for a trader behind a counter, not a warehouse with vans. No dispatch management, no proof of delivery, and batch or expiry tracking is not part of the product.",
  },
  {
    rank: 4,
    name: "Zoho Inventory",
    href: "https://www.zoho.com/inventory/",
    tagline:
      "The deepest inventory engine here, billed in dollars, with the strongest e-commerce and accounting integrations.",
    bestFor:
      "Businesses already running Zoho Books, or selling across Shopify, Jumia and Amazon at once.",
    price: "From US$29 per organisation a month",
    priceNote:
      "Free plan covers 50 orders a month and 1 user. Standard is $29/month billed annually (500 orders, 3 users, 2 locations), Premium $79, Plus $129 and Enterprise $249. Additional users, orders and locations are charged as add-ons. Prices exclude local taxes.",
    highlights: [
      "Batch, serial number and unit-of-measure conversion on the upper tiers",
      "Vendor portal, stock counting and barcode generation",
      "Integrates with Zoho Books for accounting and with Shopify for e-commerce",
      "Drop-shipping, back-ordering and composite items",
      "14-day free trial, no card required",
    ],
    drawback:
      "Billed in US dollars, so a naira devaluation lands straight on the subscription. It is also an order-fulfilment system: no van dispatch, no proof of delivery, and the free plan is far too small for a real operation.",
  },
  {
    rank: 5,
    name: "Simplebks",
    href: "https://simplebks.com/",
    tagline:
      "Accounting and POS for Nigerian SMEs, with the strongest offline story on this list.",
    bestFor:
      "Nigerian businesses whose first priority is getting the books right and keeping selling through outages.",
    price: "From ₦0 — Basic at ₦8,333 a month",
    priceNote:
      "Free forever with up to 10 invoices a month (services only). Basic is ₦8,333 a month, billed ₦100,000 a year.",
    highlights: [
      "Accounting, POS, invoicing and inventory in one place",
      "Offline selling — an approved till keeps trading for up to 24 hours with no connection, then syncs",
      "Quoted in naira, so no exchange-rate exposure",
      "14-day trial with no card required",
    ],
    drawback:
      "Offline is an Enterprise-plan feature, so the cheaper tiers still stop at the moment the network does. It is accounting-led — there is no dispatch workflow for vans or drivers.",
  },
  {
    rank: 6,
    name: "Datalex",
    href: "https://datalex.com.ng/",
    tagline:
      "Sector-specific software for pharmacies, clinics and schools, sold as a one-off fee with a low annual renewal.",
    bestFor:
      "Pharmacy, clinic and school operators who want sector modules rather than a general ledger.",
    price: "₦300,000 one-off, then ₦90,000 a year",
    priceNote:
      "Starter is ₦300,000 one-off then ₦90,000 a year. Business is ₦500,000 then ₦150,000 a year. Enterprise is ₦1,500,000 then ₦450,000 a year.",
    highlights: [
      "Modules built for specific sectors, not a generic shop system",
      "Multi-branch dashboards, stock transfers and credit ledgers",
      "AI alerts and recommendations included from the cheapest plan",
      "Priced and billed entirely in naira, with staff training on Enterprise",
    ],
    drawback:
      "The upfront fee is roughly ten times a year of the naira-priced subscriptions above. Renewal is a percentage of that fee, not a monthly running cost, which is a different commitment.",
  },
  {
    rank: 7,
    name: "MatSmartShop",
    href: "https://www.matsmartshop.com/",
    tagline:
      "A usage-unit model rather than seat pricing, so you buy capacity when you need it.",
    bestFor:
      "Businesses that want to try a POS and inventory system without a monthly commitment.",
    price: "₦0 — then about ₦10 per usage unit",
    priceNote:
      "Every business starts free with 1,000 usage units a month for daily sales, invoicing and inventory. Extra units are sold from ₦10 each.",
    highlights: [
      "Free tier with 1,000 usage units a month and no time limit",
      "No trial clock — the free tier does not expire",
      "POS, inventory and bookkeeping together",
      "Naira-first pricing with no card needed",
    ],
    drawback:
      "Usage units are an indirect way to pay, and you need to work out what a unit is worth before you can forecast the bill. It is a counter and bookkeeping product rather than a warehouse and dispatch one.",
  },
];

const COMPARISON_ROWS: ComparisonRow[] = [
  {
    label: "Starting monthly price",
    cells: ["₦35,000", "₦0", "₦2,500", "US$29", "₦0", "₦300,000 once", "₦0"],
  },
  {
    label: "Free tier available",
    cells: [true, true, false, true, true, false, true],
  },
  {
    label: "Priced in naira",
    cells: [true, true, true, false, true, true, true],
  },
  {
    label: "Multi-warehouse stock",
    cells: [true, true, true, true, true, true, true],
  },
  {
    label: "Dispatch management",
    cells: [true, false, false, "partial", false, false, false],
  },
  {
    label: "Photo proof of delivery",
    cells: [true, false, false, false, false, false, false],
  },
  {
    label: "Works offline",
    cells: [false, true, true, false, "Enterprise only", false, false],
  },
  {
    label: "Audit trail of who did what",
    cells: [true, "Professional up", "partial", true, true, true, true],
  },
  {
    label: "No card needed to start",
    cells: [true, true, true, true, true, "Sales contact", true],
  },
];

const FAQ = [
  {
    q: "What is the best inventory software in Nigeria for 2026?",
    a: "It depends on what the software has to do. For a retail business selling over a counter, MyTreda at ₦2,500 a month and InkeepX at ₦5,000 are the cheapest credible options and both work offline. For a distributor running vans, Transaxis is the one on this list that covers stock and dispatch together with photo proof of delivery. For a business already on Zoho Books, Zoho Inventory integrates better than anything else here.",
  },
  {
    q: "How much should inventory software cost in Nigeria?",
    a: "For a small single-location trader, ₦2,500 to ₦5,000 a month is the realistic range and both of those figures are published prices. For a distributor running several vans, expect ₦35,000 to ₦85,000 a month, because that tier includes dispatch workflows and multi-warehouse stock. If a quote lands far above that, ask what it includes.",
  },
  {
    q: "Which of these is cheapest?",
    a: "Free tiers aside, MyTreda at ₦2,500 a month is the cheapest paid plan on this list. InkeepX is ₦5,000, Simplebks Basic is ₦8,333, and Transaxis Standard is ₦35,000. Cheapest is not the same as best value — a cheaper tool that does not cover dispatch will cost you more in reconciliation time than it saves.",
  },
  {
    q: "Do any of these work without internet?",
    a: "Yes — InkeepX and MyTreda both work offline, and Simplebks can keep selling through an outage on its Enterprise plan. Transaxis, Zoho Inventory and Datalex require a connection. This matters more in Nigeria than most markets, so it is worth asking about before you choose.",
  },
  {
    q: "Why is Zoho Inventory priced in dollars?",
    a: "Zoho is an Indian company billing globally, and its plans are priced per organisation in US dollars. At the current rate, the $29 Standard plan is roughly ₦39,000 a month before any local tax. That is a real cost when the naira moves, and it is the main reason naira-priced tools exist in this market.",
  },
  {
    q: "Do I need batch and expiry tracking?",
    a: "If you distribute food, drinks or pharmaceuticals, yes — and you should insist on it before you buy. Zoho Inventory supports batch and serial tracking on its upper tiers. Transaxis does not have it yet. If it is a hard requirement for you, we would rather tell you now than sell you the wrong tool.",
  },
  {
    q: "Is a free plan enough to run a warehouse on?",
    a: "For a single counter, yes — the free tiers here are genuinely usable rather than a demo. For a warehouse with staff and vans, no. Transaxis's free plan allows three staff, one warehouse, 100 products and 20 dispatches a month, which is enough to test the workflow properly before you commit to anything.",
  },
];

export default function BestInventorySoftwareNigeriaPage() {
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
            { name: "Best inventory software in Nigeria 2026" },
          ]),
          faqPageSchema(FAQ),
          itemListSchema(
            ENTRIES.map((entry) => ({
              name: entry.name,
              url: entry.href.startsWith("/")
                ? `${"https://transaxis.com.ng"}${entry.href}`
                : entry.href,
            })),
            "Best inventory software in Nigeria 2026",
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
            <li className="text-ink-muted">Best inventory software in Nigeria 2026</li>
          </ol>
        </nav>

        <section className="mx-auto max-w-[1200px] px-5 pb-14 pt-10 sm:px-8 lg:pb-16">
          <Reveal>
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-brand">
              Updated {CHECKED_ON}
            </p>
            <h1 className="mt-5 max-w-3xl text-[clamp(2.25rem,5vw,3.5rem)] font-semibold leading-[1.05] tracking-[-0.02em]">
              Best inventory software in Nigeria 2026
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-ink-muted">
              Seven tools that genuinely work in Nigeria, compared on the four
              things that decide whether they will work for you: what they cost
              in naira, whether they survive a power cut, whether they track
              more than one warehouse, and whether they cover the vans.
            </p>
            <p className="mt-4 max-w-2xl text-base leading-7 text-ink-muted">
              The short answer: if you sell over a counter, MyTreda at ₦2,500 a
              month is hard to beat on price and InkeepX at ₦5,000 is the more
              capable of the two. If you run a warehouse and deliver in vans,
              the field narrows fast — most inventory software has no dispatch
              at all — and Transaxis is the one built for that job.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/pricing"
                className="inline-flex h-11 items-center rounded-control bg-brand px-5 text-sm font-medium text-white transition-colors hover:bg-brand-hover"
              >
                See Transaxis pricing
              </Link>
              <Link
                href="/inventory-software-nigeria"
                className="inline-flex h-11 items-center rounded-control border border-line-strong bg-surface px-5 text-sm font-medium text-ink transition-colors hover:bg-sunken"
              >
                Inventory software for Nigerian warehouses
              </Link>
            </div>
          </Reveal>
        </section>

        <ListicleRanking
          entries={ENTRIES}
          heading="The seven, ranked"
          subheading="Ordered by how closely each product fits inventory work done in a Nigerian warehouse or wholesale business. Every price below was taken from the vendor's own published pricing page on the date at the top of this article."
        />

        <ComparisonTable products={products} rows={COMPARISON_ROWS} />

        <ComparisonDisclosure checkedOn={CHECKED_ON} />

        <FaqSection
          items={FAQ}
          heading="Questions about choosing inventory software in Nigeria"
        />

        <CtaBand
          heading="Run a real dispatch through it before you spend anything."
          subheading="The 14-day demo is the Standard plan, with no card required. If it is not right for you, tell us why."
          related={{
            href: "/best-fmcg-distribution-software",
            label: "Best FMCG distribution software",
          }}
        />
      </main>
    </>
  );
}
