import Link from "next/link";
import { ArrowRight } from "lucide-react";
import {
  STANDARD_DISPATCHES_PER_MONTH,
  formatNaira,
  priceFor,
} from "@/lib/plans";

/**
 * A link to the public pricing page.
 *
 * Every page that quotes a price — the solution pages, the comparison
 * articles — needs somewhere for the reader to go and see the full table. A
 * price in prose with no link is a price the reader has to take on trust, and
 * a pricing page nobody links to does not rank for the thing it exists to
 * rank for.
 *
 * The price shown is read from the plan table rather than typed, so this
 * cannot advertise a number checkout does not charge.
 */
export function PricingLink({
  className = "",
  label = "See full pricing",
}: {
  className?: string;
  label?: string;
}) {
  const standard = formatNaira(priceFor("standard", "monthly"));

  return (
    <div className={`border-t border-line bg-canvas ${className}`}>
      <div className="mx-auto flex max-w-[1200px] flex-col items-start gap-4 px-5 py-10 sm:px-8 md:flex-row md:items-center md:justify-between">
        <p className="text-sm text-ink-muted">
          {standard} a month for Standard — {STANDARD_DISPATCHES_PER_MONTH}{" "}
          dispatches, five staff seats, two warehouses. Quarterly saves 10%,
          yearly 20%. Free plan and a 14-day trial, no card required.
        </p>
        <Link
          href="/pricing"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand transition-colors hover:text-brand-hover"
        >
          {label}
          <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
