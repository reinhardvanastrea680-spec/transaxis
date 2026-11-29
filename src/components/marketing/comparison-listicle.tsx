import Link from "next/link";
import { Check, ExternalLink, Minus } from "lucide-react";
import { Reveal } from "@/components/ui/reveal";

/**
 * The comparison listicle.
 *
 * The format is the one that ranks: a direct answer to the question in the
 * first paragraph, then the products in order, each with what it costs, what
 * it does and who it is for — followed by a table, a transparent note about
 * how the list was compiled, an FAQ and a call to action.
 *
 * Two rules this component enforces, because they are the two ways a
 * comparison page loses trust:
 *
 *  1. **No invented ratings.** There is no star score anywhere on this page.
 *     We have not run a scientific survey of Nigerian warehouse software and
 *     a number on a page like this reads as one. The ordering is an editorial
 *     judgement and is labelled as such.
 *
 *  2. **Every competitor price is the vendor's own published price**, with the
 *     date it was checked. Prices change; a comparison that hides that is a
 *     comparison that goes stale and starts misleading people.
 */

/** One product in the list. */
export type ListicleEntry = {
  /** Where it sits in the list, starting at 1. */
  rank: number;
  /** The product name. */
  name: string;
  /**
   * Where the name links to. Our own product links to the matching solution
   * page; everyone else links to the vendor's site.
   */
  href: string;
  /** True for our own product — changes the badge and the CTA treatment. */
  isOurs?: boolean;
  /** One line: what this product is, for whom. */
  tagline: string;
  /** "Best for" — the reason it is in the list. */
  bestFor: string;
  /** The headline price, as the vendor publishes it. */
  price: string;
  /** A qualifier on the price: currency, billing basis, what it includes. */
  priceNote?: string;
  /** What it actually does, in the order a buyer cares. */
  highlights: string[];
  /**
   * The honest limitation. Every entry has one, including ours — a
   * comparison where every product has no weaknesses is a sales page, and
   * nobody believes it.
   */
  drawback: string;
};

/** A cell in the comparison table. */
export type CellValue = boolean | "partial" | string;

/** One row of the comparison table. */
export type ComparisonRow = {
  label: string;
  /** One cell per product, in the same order as `products`. */
  cells: CellValue[];
};

/** One product in the comparison table, in the same order as the entries. */
export type ComparisonProduct = {
  name: string;
  href: string;
  isOurs?: boolean;
};

/**
 * The ranked list.
 *
 * The order is editorial. We say so on the page rather than dressing it up as
 * a measured ranking.
 */
export function ListicleRanking({
  entries,
  /** The heading above the list. */
  heading,
  /** A line under the heading explaining the ordering. */
  subheading,
}: {
  entries: ListicleEntry[];
  heading: string;
  subheading: string;
}) {
  return (
    <section className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20" aria-labelledby="ranking-heading">
      <Reveal>
        <h2
          id="ranking-heading"
          className="max-w-2xl text-3xl font-semibold leading-tight tracking-[-0.01em]"
        >
          {heading}
        </h2>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-ink-muted">{subheading}</p>
      </Reveal>

      <div className="mt-10 space-y-6">
        {entries.map((entry) => (
          <Reveal key={entry.rank}>
            <article
              className={`rounded-card border p-6 ring-1 ring-black/[0.02] lg:p-7 ${
                entry.isOurs
                  ? "border-brand/40 bg-brand-soft/30"
                  : "border-line bg-surface"
              }`}
            >
              <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
                <span className="font-mono text-2xl leading-none text-brand">
                  {String(entry.rank).padStart(2, "0")}
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="flex flex-wrap items-center gap-2.5 text-xl font-semibold tracking-[-0.01em]">
                    {entry.href.startsWith("/") ? (
                      <Link href={entry.href} className="hover:underline">
                        {entry.name}
                      </Link>
                    ) : (
                      <a
                        href={entry.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 hover:underline"
                      >
                        {entry.name}
                        <ExternalLink size={14} aria-hidden="true" />
                        <span className="sr-only">(opens in a new tab)</span>
                      </a>
                    )}
                    {entry.isOurs && (
                      <span className="rounded-full bg-brand px-2.5 py-0.5 text-xs font-medium text-white">
                        This product
                      </span>
                    )}
                  </h3>
                  <p className="mt-2 max-w-[70ch] text-sm leading-6 text-ink-muted">
                    {entry.tagline}
                  </p>
                </div>
              </div>

              <div className="mt-5 grid gap-6 lg:grid-cols-[0.85fr_1.15fr]">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-ink-faint">
                    Pricing
                  </p>
                  <p className="mt-2 text-xl font-semibold tabular tracking-[-0.01em] text-ink">
                    {entry.price}
                  </p>
                  {entry.priceNote && (
                    <p className="mt-1 text-xs leading-5 text-ink-faint">{entry.priceNote}</p>
                  )}

                  <p className="mt-5 text-[11px] font-medium uppercase tracking-[0.08em] text-ink-faint">
                    Best for
                  </p>
                  <p className="mt-2 text-sm leading-6 text-ink-muted">{entry.bestFor}</p>

                  <div
                    className={`mt-5 rounded-control border p-3 ${
                      entry.isOurs
                        ? "border-brand/30 bg-brand-soft"
                        : "border-line bg-sunken/60"
                    }`}
                  >
                    <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-ink-faint">
                      The catch
                    </p>
                    <p className="mt-1.5 text-sm leading-6 text-ink-muted">{entry.drawback}</p>
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-ink-faint">
                    What it does
                  </p>
                  <ul className="mt-3 space-y-2.5">
                    {entry.highlights.map((point) => (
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
              </div>
            </article>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/**
 * The side-by-side table.
 *
 * This is the part that gets quoted and screenshotted, so it is kept honest
 * and readable: a tick, a dash, or a short phrase. "Partial" is a real answer
 * and it is used where a yes would be a lie.
 */
export function ComparisonTable({
  products,
  rows,
}: {
  products: ComparisonProduct[];
  rows: ComparisonRow[];
}) {
  return (
    <section
      className="border-y border-line bg-surface"
      aria-labelledby="comparison-table-heading"
    >
      <div className="mx-auto max-w-[1200px] px-5 py-16 sm:px-8 lg:py-20">
        <Reveal>
          <h2
            id="comparison-table-heading"
            className="max-w-2xl text-3xl font-semibold leading-tight tracking-[-0.01em]"
          >
            Side by side
          </h2>
        </Reveal>
        <Reveal delay={0.05} className="mt-10">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <caption className="sr-only">
                Feature comparison of the inventory, distribution and dispatch
                software listed above
              </caption>
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="border-b border-line pb-3 pr-4 text-xs font-medium uppercase tracking-[0.08em] text-ink-faint"
                  >
                    Feature
                  </th>
                  {products.map((product) => (
                    <th
                      key={product.name}
                      scope="col"
                      className="border-b border-line pb-3 pr-4 text-xs font-medium uppercase tracking-[0.08em] text-ink-faint"
                    >
                      {product.href.startsWith("/") ? (
                        <Link href={product.href} className="hover:text-ink">
                          {product.name}
                        </Link>
                      ) : (
                        <a
                          href={product.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hover:text-ink"
                        >
                          {product.name}
                        </a>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.label}>
                    <th
                      scope="row"
                      className="border-b border-line py-4 pr-4 align-top text-sm font-medium text-ink"
                    >
                      {row.label}
                    </th>
                    {row.cells.map((cell, index) => (
                      <td
                        key={`${row.label}-${products[index]?.name ?? index}`}
                        className="border-b border-line py-4 pr-4 align-top text-sm text-ink-muted"
                      >
                        {cell === true ? (
                          <span className="inline-flex items-center gap-1.5">
                            <Check
                              size={15}
                              className="shrink-0 text-brand"
                              aria-hidden="true"
                            />
                            <span className="sr-only">Yes</span>
                            <span aria-hidden="true">Yes</span>
                          </span>
                        ) : cell === false ? (
                          <span className="inline-flex items-center gap-1.5">
                            <Minus
                              size={15}
                              className="shrink-0 text-ink-faint"
                              aria-hidden="true"
                            />
                            <span className="sr-only">No</span>
                            <span aria-hidden="true">No</span>
                          </span>
                        ) : (
                          <span>{cell}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/**
 * The transparency note.
 *
 * It says plainly that we make one of the products on the list, that the
 * ordering is editorial, and that competitor prices were checked on a
 * specific date. A comparison page that hides who wrote it is a page nobody
 * should trust, and saying this out loud costs nothing except the small
 * number of clicks it might lose.
 */
export function ComparisonDisclosure({
  checkedOn,
  ourProduct = "Transaxis",
}: {
  checkedOn: string;
  ourProduct?: string;
}) {
  return (
    <section
      className="mx-auto max-w-[1200px] px-5 py-14 sm:px-8 lg:py-16"
      aria-labelledby="disclosure-heading"
    >
      <Reveal>
        <div className="rounded-card border border-line bg-sunken/60 p-6">
          <h2
            id="disclosure-heading"
            className="text-sm font-medium text-ink"
          >
            How this list was put together
          </h2>
          <div className="mt-3 space-y-3 text-sm leading-7 text-ink-muted">
            <p>
              We make {ourProduct}, and {ourProduct} appears on this list. The
              other products are not ours and we have no say in how they are
              built or priced — their entries come from each vendor&apos;s own
              published pricing and feature pages.
            </p>
            <p>
              The order is an editorial judgement based on how closely a product
              fits the work described in the question. It is not a measured
              score, and we have not put star ratings on this page because we
              have not run a survey that would justify them.
            </p>
            <p>
              Prices for every other product were checked against the
              vendor&apos;s own pricing page on {checkedOn}. Prices change
              without notice, so confirm the current figure on the vendor&apos;s
              site before you buy — and if you find one listed wrongly here,
              tell us and we will correct it.
            </p>
          </div>
        </div>
      </Reveal>
    </section>
  );
}
