"use client";

/**
 * Charts for the platform-admin revenue panel.
 *
 * Written as plain SVG rather than a charting library, for three reasons:
 * the panel is the only place that needs a chart, so a dependency would
 * weigh the whole bundle for one page; the charts have to inherit the
 * panel's colours exactly, which a library's theme system makes awkward;
 * and the data is a handful of bars and slices, which is not what the
 * libraries are for.
 *
 * The charts read the CSS variables the rest of the app uses, so they
 * follow the theme without a second palette to keep in step.
 */

import { useId } from "react";

/** A colour per plan, matching the badges elsewhere in the panel. */
export const PLAN_CHART_COLORS: Record<string, string> = {
  standard: "var(--brand)",
  pro: "var(--accent, var(--brand))",
  max: "var(--ink-faint)",
  trial: "var(--ink-faint)",
  free: "var(--line)",
};

function niceCeiling(value: number): number {
  if (value <= 0) return 1;
  // Round up to a readable step so the axis labels are round numbers.
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const scaled = value / magnitude;
  const step = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  return step * magnitude;
}

/**
 * A column chart of revenue by month.
 *
 * The bars are drawn from the bottom, so the height of each one is
 * proportional to the money in that month — the comparison the chart
 * exists to make.
 */
export function RevenueByMonthChart({
  months,
  formatValue,
}: {
  months: Array<{
    key: string;
    label: string;
    collectedKobo: number;
    payments: number;
    newSubscriptions: number;
    renewals: number;
  }>;
  formatValue: (kobo: number) => string;
}) {
  const gradientId = useId();
  if (!months.length) {
    return (
      <p className="rounded-control bg-sunken p-6 text-center text-sm text-ink-muted">
        No payments have been recorded yet.
      </p>
    );
  }

  // The coordinate space is a fixed 700x260 and the SVG scales to fit it
  // UNIFORMLY. An earlier version used a 100-wide viewBox with
  // `preserveAspectRatio="none"`, which stretched the drawing to the
  // container's width and scaled the axis label up with it — the chart
  // showed a single enormous "₦500,000" and no bars.
  const WIDTH = 700;
  const HEIGHT = 260;
  const GUTTER = 74; // room for the axis labels on the left
  const PLOT_TOP = 12;
  const PLOT_BOTTOM = 200; // the baseline
  const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP;
  const PLOT_WIDTH = WIDTH - GUTTER - 8;

  const max = niceCeiling(Math.max(...months.map((month) => month.collectedKobo)));
  const slot = PLOT_WIDTH / months.length;
  const barWidth = Math.min(70, slot * 0.6);

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-auto w-full"
        role="img"
        aria-label={`Revenue by month. ${months
          .map((month) => `${month.label}: ${formatValue(month.collectedKobo)}`)
          .join(", ")}`}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.95" />
            <stop offset="100%" stopColor="var(--brand)" stopOpacity="0.45" />
          </linearGradient>
        </defs>

        {/* The gridlines and the axis label. */}
        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
          const y = PLOT_BOTTOM - fraction * PLOT_HEIGHT;
          return (
            <g key={fraction}>
              <line
                x1={GUTTER}
                x2={WIDTH - 8}
                y1={y}
                y2={y}
                stroke="var(--line)"
                strokeWidth="1"
              />
              <text
                x={GUTTER - 8}
                y={y + 4}
                fontSize="11"
                textAnchor="end"
                fill="var(--ink-faint)"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {formatValue(max * fraction)}
              </text>
            </g>
          );
        })}

        {months.map((month, index) => {
          const value = Math.max(0, month.collectedKobo);
          const barHeight = max > 0 ? (value / max) * PLOT_HEIGHT : 0;
          const centre = GUTTER + slot * (index + 0.5);
          const x = centre - barWidth / 2;
          return (
            <g key={month.key}>
              <rect
                x={x}
                y={PLOT_BOTTOM - barHeight}
                width={barWidth}
                height={Math.max(barHeight, 1)}
                rx="4"
                fill={`url(#${gradientId})`}
              >
                <title>
                  {`${month.label}: ${formatValue(value)} from ${month.payments} payment(s)`}
                </title>
              </rect>
              {/* The amount, above the bar. */}
              {barHeight > 26 && (
                <text
                  x={centre}
                  y={PLOT_BOTTOM - barHeight - 6}
                  fontSize="11"
                  textAnchor="middle"
                  fill="var(--ink)"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {formatValue(value)}
                </text>
              )}
              <text
                x={centre}
                y={PLOT_BOTTOM + 18}
                fontSize="12"
                textAnchor="middle"
                fill="var(--ink-muted)"
              >
                {month.label}
              </text>
              <text
                x={centre}
                y={PLOT_BOTTOM + 34}
                fontSize="10.5"
                textAnchor="middle"
                fill="var(--ink-faint)"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {`${month.newSubscriptions} new · ${month.renewals} renewed`}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * A ring chart of revenue by plan.
 *
 * The slices are drawn as arcs. A plan with no revenue is left out rather
 * than drawn as a zero-width slice, so the ring never shows an empty
 * segment with a label on it.
 */
export function RevenueByPlanChart({
  entries,
  formatValue,
}: {
  entries: Array<{
    plan: string;
    label: string;
    collectedKobo: number;
    payments: number;
    organisations: number;
  }>;
  formatValue: (kobo: number) => string;
}) {
  const total = entries.reduce((sum, entry) => sum + entry.collectedKobo, 0);

  if (!entries.length || total <= 0) {
    return (
      <p className="rounded-control bg-sunken p-6 text-center text-sm text-ink-muted">
        No revenue by plan yet.
      </p>
    );
  }

  const radius = 42;
  const stroke = 18;
  const circumference = 2 * Math.PI * radius;

  // Each slice starts where the one before it ended, so the running total
  // is worked out BEFORE the markup is built rather than while it is being
  // built — a variable that is reassigned part-way through a render is the
  // kind of thing that behaves differently on the next one.
  const slices = entries.map((entry) => {
    const start = entries
      .slice(0, entries.indexOf(entry))
      .reduce((sum, earlier) => sum + earlier.collectedKobo, 0);
    return { entry, start };
  });

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <svg
        viewBox="0 0 120 120"
        className="size-40 shrink-0"
        role="img"
        aria-label={`Revenue by plan. ${entries
          .map((entry) => `${entry.label}: ${formatValue(entry.collectedKobo)}`)
          .join(", ")}`}
      >
        <circle
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          stroke="var(--line)"
          strokeWidth={stroke}
        />
        {slices.map(({ entry, start }) => {
          const fraction = entry.collectedKobo / total;
          const length = fraction * circumference;
          const dash = `${length} ${circumference - length}`;
          const rotation = (start / total) * 360;
          return (
            <circle
              key={entry.plan}
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke={PLAN_CHART_COLORS[entry.plan] ?? "var(--brand)"}
              strokeWidth={stroke}
              strokeDasharray={dash}
              transform={`rotate(${rotation - 90} 60 60)`}
            >
              <title>
                {`${entry.label}: ${formatValue(entry.collectedKobo)} (${Math.round(
                  fraction * 100,
                )}%)`}
              </title>
            </circle>
          );
        })}
        <text
          x="60"
          y="57"
          fontSize="13"
          textAnchor="middle"
          fill="var(--ink)"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {formatValue(total)}
        </text>
        <text x="60" y="70" fontSize="6.5" textAnchor="middle" fill="var(--ink-muted)">
          collected
        </text>
      </svg>

      <ul className="w-full space-y-2.5">
        {entries.map((entry) => {
          const fraction = total > 0 ? entry.collectedKobo / total : 0;
          return (
            <li key={entry.plan} className="flex items-center gap-3">
              <span
                className="size-3 shrink-0 rounded-full"
                style={{ background: PLAN_CHART_COLORS[entry.plan] ?? "var(--brand)" }}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-ink">{entry.label}</span>
                <span className="block text-xs text-ink-muted">
                  {`${entry.payments} payment(s) · ${entry.organisations} organisation(s)`}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-sm font-semibold text-ink">
                  {formatValue(entry.collectedKobo)}
                </span>
                <span className="block text-xs text-ink-muted">
                  {`${Math.round(fraction * 100)}%`}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * A horizontal bar of how the accounts and organisations are spread across
 * the plans.
 *
 * One bar per plan, so the reader can compare the head counts directly
 * against the revenue chart above.
 */
export function PlanHeadcountChart({
  rows,
}: {
  rows: Array<{ plan: string; label: string; organizations: number; users: number }>;
}) {
  const max = Math.max(1, ...rows.map((row) => Math.max(row.organizations, row.users)));

  return (
    <div className="space-y-4">
      {rows.map((row) => (
        <div key={row.plan}>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-medium text-ink">{row.label}</span>
            <span className="text-xs text-ink-muted">
              {`${row.organizations} org · ${row.users} user${row.users === 1 ? "" : "s"}`}
            </span>
          </div>
          <div className="mt-1.5 space-y-1">
            <div className="h-2.5 overflow-hidden rounded-full bg-sunken">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${(row.organizations / max) * 100}%`,
                  background: "var(--brand)",
                }}
              />
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-sunken">
              <div
                className="h-full rounded-full"
                style={{
                  width: `${(row.users / max) * 100}%`,
                  background: "var(--ink-faint)",
                }}
              />
            </div>
          </div>
        </div>
      ))}
      <div className="flex items-center gap-4 pt-1 text-xs text-ink-muted">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-full" style={{ background: "var(--brand)" }} />
          Organisations
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="size-2.5 rounded-full"
            style={{ background: "var(--ink-faint)" }}
          />
          Accounts
        </span>
      </div>
    </div>
  );
}
