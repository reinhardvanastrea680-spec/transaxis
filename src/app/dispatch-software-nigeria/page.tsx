import type { Metadata } from "next";
import Link from "next/link";
import { Check, ChevronRight } from "lucide-react";
import { Reveal, RevealGroup, RevealItem } from "@/components/ui/reveal";
import { JsonLd } from "@/components/json-ld";
import { FaqSection } from "@/components/marketing/faq-section";
import { CtaBand } from "@/components/marketing/cta-band";
import { PricingLink } from "@/components/marketing/pricing-link";
import { breadcrumbSchema, faqPageSchema, pageMetadata } from "@/lib/seo";
import {
  CONTACT_PHONES,
  FOUNDING_MONTH,
  WHATSAPP_DEFAULT_MESSAGE,
  whatsappLink,
} from "@/lib/company";

const TITLE = "Dispatch Software for Nigerian Logistics Teams";
const DESCRIPTION =
  "Assign a van, track every run from pickup to proof of delivery, and stop delivery disputes being settled by argument. Built for Nigerian logistics teams.";

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: "/dispatch-software-nigeria",
});

const FAQ = [
  {
    q: "What does dispatch software actually solve?",
    a: "It solves the gap between a van leaving and a delivery being confirmed. Most operations have no record of what left the yard, so a delivery that is disputed becomes an argument rather than a lookup. Transaxis records the load, the vehicle, the driver, the pickup and the photo of the delivery, and then makes the office confirm it.",
  },
  {
    q: "How many dispatches can we run?",
    a: "The Standard plan allows 150 dispatches a month, which suits roughly five to seven van loads a working day. Pro and Max have no dispatch ceiling at all. The free plan allows 20 a month, which is enough to run a real week and see whether the workflow fits.",
  },
  {
    q: "What proof of delivery does a driver send?",
    a: "A photo taken at the delivery point, on the driver's own phone, against the dispatch. That photo moves the run to delivered-pending. It does not close the run — someone in the office has to look at it and confirm, and the server refuses the transition otherwise.",
  },
  {
    q: "Does the driver see the whole operation?",
    a: "No. A driver sees only the runs assigned to them. Not other vehicles, not other drivers' loads, not stock levels, not profit. The screen is deliberately small, because a driver on a phone between stops should not have access to the warehouse's cost sheet.",
  },
  {
    q: "Can a driver change the quantity on a run?",
    a: "No. The quantity is set when the dispatch is created. A driver can record that stock was picked up and can send proof of delivery, but cannot edit what was loaded. If the load is wrong, it is corrected in the office and the change is logged against whoever made it.",
  },
  {
    q: "Will it work on the phones our drivers carry?",
    a: "Yes. Transaxis installs to an Android or iOS home screen and runs full-screen without going through an app store. Sending delivery proof needs a camera and a connection at the moment of delivery — the photo is what moves the run forward, so there is no offline mode.",
  },
  {
    q: "We run several depots. Does each one get its own view?",
    a: "Yes. Stock is tracked per warehouse rather than as one pooled number, and a dispatch is raised against a specific warehouse and vehicle. Standard covers two warehouses; Pro and Max cover more.",
  },
  {
    q: "Can we plan routes?",
    a: "Not yet. Route optimisation, distance pricing and fuel tracking are not in the product today. Transaxis covers the record of what moved, who moved it and whether it arrived — planning a route is a separate job it does not do yet.",
  },
  {
    q: "What does it cost?",
    a: "Standard is ₦35,000 a month, Pro is ₦60,000 and Max is ₦85,000. Quarterly saves 10% and yearly saves 20%. There is a free plan and a 14-day demo of Standard, and no card is required to start either.",
  },
];

const FAILURES = [
  {
    title: "The delivery is a claim, not a fact",
    body: "The driver says it landed. The customer says it did not. Without evidence from the doorstep, the argument is settled by whoever is more senior, not by what actually happened.",
  },
  {
    title: "Nobody can say what was on the van",
    body: "The load sheet was written in a hurry, the driver has moved on to three more runs, and the stock figure was never reduced. The discrepancy surfaces at stocktake, weeks after the day it belongs to.",
  },
  {
    title: "The customer who never got it is found last",
    body: "Failed deliveries are not exceptions anyone is chasing, because there is no list of them. The customer notices first — usually by not answering the phone.",
  },
];

const CAPABILITIES = [
  {
    title: "A dispatch with a chain of custody",
    points: [
      "Created in the office against a vehicle, a driver and a warehouse",
      "Moves through assigned, in transit, delivered-pending and delivered",
      "Stock is reduced when the load is picked up, not when it is delivered",
      "Every transition records who made it and when",
    ],
  },
  {
    title: "Proof that comes from the doorstep",
    points: [
      "The driver sends a photo at the delivery point",
      "The run becomes delivered-pending — not delivered",
      "Office staff confirm or reject against that photo",
      "The confirmation is logged, so the decision is auditable",
    ],
  },
  {
    title: "Accountability without surveillance",
    points: [
      "Drivers see only their own assigned runs",
      "Owner, manager, warehouse and driver roles each see a limited screen",
      "Removing someone's access does not erase what they already did",
      "Join codes let a team member in without an invite email",
    ],
  },
];

const WORKFLOW = [
  {
    step: "01",
    title: "The office loads the van",
    body: "A dispatch is created against a vehicle and a driver, listing what is going out. The stock leaves the warehouse at this point and the movement is attributed to the staff member who loaded it.",
  },
  {
    step: "02",
    title: "The driver picks up and sets off",
    body: "The driver sees the run on their phone and nothing else. Marking the load picked up is the driver's only forward movement — they cannot change the quantity, and they cannot close the run.",
  },
  {
    step: "03",
    title: "Proof is captured at the door",
    body: "At the delivery point the driver takes a photo and sends it. The run becomes delivered-pending. If the customer refuses the load, the refusal is recorded the same way.",
  },
  {
    step: "04",
    title: "The office confirms and the day closes",
    body: "Someone reviews the photo and confirms. Only then is it delivered. At month end, vans out and deliveries confirmed are the same number — or the gap is attached to a named run.",
  },
];

export default function DispatchSoftwareNigeriaPage() {
  return (
    <>
      <JsonLd
        data={[
          breadcrumbSchema([
            { name: "Home", path: "/" },
            { name: "Dispatch software for Nigeria" },
          ]),
          faqPageSchema(FAQ),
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
            <li className="text-ink-muted">Dispatch software for Nigeria</li>
          </ol>
        </nav>

        <section className="mx-auto max-w-[1200px] px-5 pb-16 pt-10 sm:px-8 lg:pb-20">
          <Reveal>
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-brand">
              For logistics teams
            </p>
            <h1 className="mt-5 max-w-3xl text-[clamp(2.25rem,5vw,3.5rem)] font-semibold leading-[1.05] tracking-[-0.02em]">
              Dispatch software for Nigerian logistics teams
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-8 text-ink-muted">
              {DESCRIPTION}
            </p>
            <p className="mt-4 max-w-2xl text-base leading-7 text-ink-muted">
              Most delivery disputes in Nigeria are not disputes about the
              product. They are disputes about what left the building. Transaxis
              is built around the record: what was loaded, which van it went on,
              who drove it, and the photograph taken at the door — with the
              office confirming it rather than the driver.
            </p>
          </Reveal>
        </section>

        <section className="border-y border-line bg-surface" aria-labelledby="dispatch-problem">
          <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20">
            <Reveal>
              <h2
                id="dispatch-problem"
                className="max-w-2xl text-3xl font-semibold leading-tight tracking-[-0.01em]"
              >
                Where a delivery operation actually breaks down
              </h2>
            </Reveal>
            <RevealGroup className="mt-10 grid gap-8 md:grid-cols-3">
              {FAILURES.map((item) => (
                <RevealItem key={item.title}>
                  <div className="border-line md:border-l md:pl-6 md:first:border-l-0 md:first:pl-0">
                    <h3 className="text-base font-medium">{item.title}</h3>
                    <p className="mt-2 text-sm leading-7 text-ink-muted">{item.body}</p>
                  </div>
                </RevealItem>
              ))}
            </RevealGroup>
          </div>
        </section>

        <section
          className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20"
          aria-labelledby="dispatch-run"
        >
          <Reveal>
            <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-brand">
              One run, start to finish
            </p>
            <h2
              id="dispatch-run"
              className="mt-4 max-w-2xl text-3xl font-semibold leading-tight tracking-[-0.01em]"
            >
              What a delivery looks like in the system
            </h2>
          </Reveal>

          <div className="mt-10 divide-y divide-line border-y border-line">
            {WORKFLOW.map((item) => (
              <Reveal key={item.step}>
                <div className="grid gap-4 py-7 sm:grid-cols-[auto_1fr] sm:gap-8">
                  <span className="font-mono text-sm text-brand">{item.step}</span>
                  <div>
                    <h3 className="text-base font-medium">{item.title}</h3>
                    <p className="mt-2 max-w-[70ch] text-sm leading-7 text-ink-muted">
                      {item.body}
                    </p>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        <section
          className="border-y border-line bg-surface"
          aria-labelledby="dispatch-capabilities"
        >
          <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20">
            <Reveal>
              <h2
                id="dispatch-capabilities"
                className="max-w-2xl text-3xl font-semibold leading-tight tracking-[-0.01em]"
              >
                What you get
              </h2>
            </Reveal>
            <div className="mt-10 grid gap-10 lg:grid-cols-3">
              {CAPABILITIES.map((block) => (
                <Reveal key={block.title} delay={0.05}>
                  <div>
                    <h3 className="text-lg font-medium">{block.title}</h3>
                    <ul className="mt-4 space-y-3">
                      {block.points.map((point) => (
                        <li
                          key={point}
                          className="flex gap-2.5 text-sm leading-6 text-ink-muted"
                        >
                          <Check
                            size={16}
                            className="mt-0.5 shrink-0 text-brand"
                            aria-hidden="true"
                          />
                          <span>{point}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* The differentiator — the same rule the other two pages lead with. */}
        <section className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20" aria-labelledby="driver-rule">
          <div className="grid gap-10 lg:grid-cols-[0.85fr_1.15fr]">
            <Reveal>
              <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-brand">
                The rule that settles disputes
              </p>
              <h2
                id="driver-rule"
                className="mt-4 max-w-sm text-3xl font-semibold leading-tight tracking-[-0.01em]"
              >
                A driver cannot mark a delivery as delivered.
              </h2>
            </Reveal>
            <Reveal delay={0.05}>
              <div className="space-y-4 text-sm leading-7 text-ink-muted">
                <p>
                  In most systems the person who benefits from a delivery being
                  recorded is the same person who records it. That is a
                  structural problem, not a discipline problem, and no amount of
                  supervision fixes it.
                </p>
                <p>
                  Here, a driver can only send proof — a photo taken at the
                  delivery point. The dispatch becomes{" "}
                  <em>delivered-pending</em>. It becomes <em>delivered</em> only
                  when someone in the office has seen that photo and confirmed
                  it. The server refuses the transition otherwise, so it is not
                  a policy anyone can forget to follow.
                </p>
                <p>
                  At the end of the month, the number of confirmed deliveries and
                  the number of vans that left the yard are the same number — or
                  the difference is visible, and attributable to a named run.
                </p>
              </div>
            </Reveal>
          </div>
        </section>

        {/* Who it fits, and what it is not */}
        <section
          className="border-y border-line bg-surface"
          aria-labelledby="dispatch-fits"
        >
          <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20">
            <Reveal>
              <h2
                id="dispatch-fits"
                className="max-w-2xl text-3xl font-semibold leading-tight tracking-[-0.01em]"
              >
                Who this is for, and who it is not
              </h2>
            </Reveal>
            <div className="mt-10 grid gap-8 md:grid-cols-2">
              <Reveal>
                <div className="rounded-card border border-line bg-canvas p-6">
                  <h3 className="text-sm font-medium text-ink">A good fit</h3>
                  <ul className="mt-4 space-y-3">
                    {[
                      "Operations running one to several vans a day",
                      "Businesses where a delivery dispute is currently settled by argument",
                      "Teams who need to know what left which warehouse, on which van",
                      "Drivers on ordinary Android phones, not company handsets",
                    ].map((point) => (
                      <li
                        key={point}
                        className="flex gap-2.5 text-sm leading-6 text-ink-muted"
                      >
                        <Check
                          size={16}
                          className="mt-0.5 shrink-0 text-brand"
                          aria-hidden="true"
                        />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </Reveal>
              <Reveal delay={0.05}>
                <div className="rounded-card border border-line bg-canvas p-6">
                  <h3 className="text-sm font-medium text-ink">Not the right tool</h3>
                  <ul className="mt-4 space-y-3">
                    {[
                      "Route optimisation, distance pricing or fuel tracking — not built yet",
                      "Van sales and field order capture — dispatches start in the office",
                      "Full accounting, invoicing or payroll",
                      "Operations that must keep working with no internet at all",
                    ].map((point) => (
                      <li
                        key={point}
                        className="flex gap-2.5 text-sm leading-6 text-ink-muted"
                      >
                        <span
                          aria-hidden="true"
                          className="mt-2 size-1.5 shrink-0 rounded-full bg-ink-faint"
                        />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        {/* Contact */}
        <section
          className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20"
          aria-labelledby="dispatch-contact-heading"
        >
          <Reveal>
            <div className="rounded-card border border-line bg-surface p-6 ring-1 ring-black/[0.02]">
              <h2 id="dispatch-contact-heading" className="text-lg font-medium text-ink">
                Talk to a person, not a form
              </h2>
              <p className="mt-2 text-sm leading-6 text-ink-muted">
                We are in Abuja and we answer our own phones. Founded{" "}
                {FOUNDING_MONTH}.
              </p>
              <ul className="mt-4 space-y-1.5 text-sm text-ink-muted">
                {CONTACT_PHONES.map((phone) => (
                  <li key={phone.tel}>
                    Phone:{" "}
                    <a className="text-brand hover:underline" href={`tel:${phone.tel}`}>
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
              </ul>
            </div>
          </Reveal>
        </section>

        <FaqSection items={FAQ} heading="Questions logistics teams ask" />

        <CtaBand
          heading="Settle it with a photograph."
          subheading="Run one van on it for a week and compare the reconciliation to how you do it now."
          related={{
            href: "/fmcg-distribution-software",
            label: "Inventory and dispatch software for FMCG distributors",
          }}
        />
        <PricingLink />
      </main>
    </>
  );
}
