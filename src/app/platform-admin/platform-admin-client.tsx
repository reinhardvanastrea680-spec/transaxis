"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";
import {
  AlertCircle,
  Building2,
  CalendarDays,
  ChevronDown,
  CreditCard,
  Download,
  MapPin,
  Search,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Users,
  Warehouse,
} from "lucide-react";
import {
  CYCLE_LABELS,
  PLAN_META,
  formatNaira,
  planLabel,
  type PlanId,
} from "@/lib/plans";
import type {
  PlatformDashboardData,
  PlatformOrganization,
} from "@/lib/platform-admin-data";
import {
  deletePlatformAccount,
  deletePlatformOrganisation,
  previewOrganisationDelete,
  suspendPlatformAccount,
} from "./actions";
import {
  PlanHeadcountChart,
  RevenueByMonthChart,
  RevenueByPlanChart,
} from "./revenue-charts";
import type { RevenueReport } from "@/lib/platform-revenue";

type Tab = "overview" | "revenue" | "organizations" | "users" | "warehouses";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "revenue", label: "Revenue" },
  { id: "organizations", label: "Organisations" },
  { id: "users", label: "People" },
  { id: "warehouses", label: "Warehouses" },
];
const PLAN_ORDER: PlanId[] = ["free", "trial", "standard", "pro", "max"];

function formatDate(value: string | null, withTime = false): string {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
    ...(withTime ? { timeStyle: "short" } : {}),
    timeZone: "Africa/Lagos",
  }).format(date);
}

function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function PlanBadge({ org }: { org: PlatformOrganization }) {
  const className = org.status === "active"
    ? "bg-brand-soft text-brand-ink"
    : org.status === "expired"
      ? "bg-danger-soft text-danger"
      : "bg-sunken text-ink-muted";
  return (
    <div>
      <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${className}`}>
        {planLabel(org.currentPlan)}
      </span>
      {org.status === "expired" && (
        <p className="mt-1 text-xs text-danger">{planLabel(org.storedPlan)} expired</p>
      )}
    </div>
  );
}

function MetricCard({ label, value, detail, icon }: {
  label: string;
  value: string;
  detail: string;
  icon: ReactNode;
}) {
  return (
    <div className="rounded-card border border-line bg-surface p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">{label}</p>
        <span className="text-brand" aria-hidden="true">{icon}</span>
      </div>
      <p className="mt-4 text-3xl font-semibold tracking-[-0.03em] text-ink">{value}</p>
      <p className="mt-1 text-xs leading-5 text-ink-muted">{detail}</p>
    </div>
  );
}

function ConfirmDialog({
  isOpen,
  title,
  message,
  onConfirm,
  onCancel,
  loading = false,
  variant = "danger",
}: {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  loading?: boolean;
  variant?: "danger" | "warning";
}) {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onCancel}>
      <div className="w-full max-w-md rounded-card bg-surface p-6 shadow-xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center gap-2 text-lg font-semibold text-ink">
          {variant === "danger"
            ? <AlertCircle size={22} className="text-danger" aria-hidden="true" />
            : <AlertCircle size={22} className="text-warn" aria-hidden="true" />}
          {title}
        </div>
        <p className="mt-4 text-sm leading-6 text-ink-muted">{message}</p>
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" onClick={onCancel} className="rounded-control border border-line px-4 py-2 text-sm font-medium text-ink hover:bg-sunken">
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`rounded-control px-4 py-2 text-sm font-medium text-white disabled:opacity-50 ${variant === "danger" ? "bg-danger hover:opacity-90" : "bg-warn hover:opacity-90"}`}
          >
            {loading ? "Working…" : "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PlatformAdminDashboard({ data, revenue, adminEmail }: {
  data: PlatformDashboardData;
  revenue: RevenueReport;
  adminEmail: string;
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const [query, setQuery] = useState("");
  const [planFilter, setPlanFilter] = useState<"all" | PlanId>("all");
  const [expandedOrg, setExpandedOrg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string; email: string; isOwner: boolean } | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<{ id: string; name: string } | null>(null);
  const [working, setWorking] = useState(false);
  // The organisation delete is planned before it is confirmed: the
  // organisation row cascades to its members' profile rows, so the
  // administrator has to see who is affected before agreeing to it.
  const [orgDelete, setOrgDelete] = useState<{
    id: string;
    name: string;
    members: Array<{
      id: string;
      email: string | null;
      name: string | null;
      role: string | null;
      isPlatformAdmin: boolean;
    }>;
    removedCount: number;
    keptCount: number;
  } | null>(null);
  const [orgDeleteLoading, setOrgDeleteLoading] = useState(false);
  const needle = query.trim().toLocaleLowerCase("en-NG");

  /**
   * How many organisations and how many accounts sit on each plan.
   *
   * The chart needs both numbers for every plan, including the plans
   * nobody is on, so the shape of the chart does not change as the
   * business does.
   */
  const planHeadcount = useMemo(
    () =>
      PLAN_ORDER.map((plan) => ({
        plan,
        label: PLAN_META[plan].label,
        organizations: data.planCounts[plan] ?? 0,
        users: data.users.filter((user) => {
          const org = data.organizations.find((entry) => entry.id === user.orgId);
          return org ? org.currentPlan === plan : plan === "free";
        }).length,
      })),
    [data.planCounts, data.organizations, data.users],
  );

  const organizations = useMemo(() => data.organizations.filter((org) => {
    if (planFilter !== "all" && org.currentPlan !== planFilter) return false;
    if (!needle) return true;
    const searchable = [
      org.name,
      ...org.owners.flatMap((owner) => [owner.name, owner.email]),
      ...org.warehouses.flatMap((warehouse) => [warehouse.name, warehouse.location ?? ""]),
    ].join(" ").toLocaleLowerCase("en-NG");
    return searchable.includes(needle);
  }), [data.organizations, needle, planFilter]);

  const users = useMemo(() => data.users.filter((user) => {
    if (!needle) return true;
    return [user.name, user.email, user.orgName, user.role]
      .join(" ").toLocaleLowerCase("en-NG").includes(needle);
  }), [data.users, needle]);

  const warehouses = useMemo(() => data.warehouses.filter((warehouse) => {
    if (!needle) return true;
    return [warehouse.orgName, warehouse.name, warehouse.location ?? ""]
      .join(" ").toLocaleLowerCase("en-NG").includes(needle);
  }), [data.warehouses, needle]);

  function selectTab(next: Tab) {
    setTab(next);
    setQuery("");
    setExpandedOrg(null);
  }

  function exportCsv() {
    if (tab === "overview") return;
    let rows: unknown[][];
    let headers: string[];
    if (tab === "revenue") {
      headers = [
        "Organisation",
        "Accounts",
        "Paid on",
        "Plan",
        "Cycle",
        "Amount",
        "Amount source",
        "Kind",
        "Plan changed",
        "Cycle changed",
        "Reference",
        "Source",
      ];
      rows = revenue.payments.map((payment) => [
        payment.orgName,
        payment.organisationSize,
        payment.paidAt,
        payment.plan ? planLabel(payment.plan) : "Not recorded",
        payment.cycle ? CYCLE_LABELS[payment.cycle] : "Not recorded",
        payment.amountKobo,
        payment.amountSource,
        payment.isNewSubscription ? "New subscription" : "Renewal",
        payment.isPlanChange ? "Yes" : "No",
        payment.isCycleChange ? "Yes" : "No",
        payment.reference ?? "Not recorded",
        payment.source ?? "Not recorded",
      ]);
    } else if (tab === "organizations") {
      headers = ["Organisation", "Owner emails", "Current plan", "Status", "First member joined", "Plan started", "First paid", "Last payment", "Expires", "Team size", "Warehouses", "Locations"];
      rows = organizations.map((org) => [
        org.name,
        org.owners.map((owner) => owner.email).join("; "),
        planLabel(org.currentPlan), org.status, org.joinedAt, org.planStartedAt,
        org.firstPaidAt, org.lastPaymentAt, org.expiresAt, org.teamSize,
        org.warehouses.map((warehouse) => warehouse.name).join("; "),
        org.warehouses.map((warehouse) => warehouse.location ?? "Not provided").join("; "),
      ]);
    } else if (tab === "users") {
      headers = ["Name", "Email", "Organisation", "Role", "Joined", "Last sign-in", "Email confirmed"];
      rows = users.map((user) => [user.name, user.email, user.orgName, user.role, user.joinedAt, user.lastSignInAt, user.emailConfirmed ? "Yes" : "No"]);
    } else {
      headers = ["Organisation", "Warehouse", "Location", "Added"];
      rows = warehouses.map((warehouse) => [warehouse.orgName, warehouse.name, warehouse.location ?? "Not provided", warehouse.createdAt]);
    }
    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `transaxis-${tab}-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setWorking(true);
    try {
      const result = await deletePlatformAccount(deleteTarget.id);
      if (!result.success) {
        window.alert(`Could not delete the account: ${result.error}`);
        return;
      }
      window.location.reload();
    } catch {
      window.alert("Could not delete the account. Please try again.");
    } finally {
      setWorking(false);
      setDeleteTarget(null);
    }
  }

  /**
   * Opens the organisation delete, with the plan already worked out.
   *
   * The plan is fetched rather than worked out in the browser, because it
   * depends on who is on the platform-admin allowlist — and that list is
   * server-side. The browser is told what will happen; it does not decide.
   */
  async function openOrganisationDelete(org: { id: string; name: string }) {
    setOrgDeleteLoading(true);
    try {
      const preview = await previewOrganisationDelete(org.id);
      if (!preview.success) {
        window.alert(`Could not prepare the delete: ${preview.error}`);
        return;
      }
      setOrgDelete({
        id: preview.orgId,
        name: preview.orgName,
        members: preview.members,
        removedCount: preview.removedCount,
        keptCount: preview.keptCount,
      });
    } catch {
      window.alert("Could not prepare the delete. Please try again.");
    } finally {
      setOrgDeleteLoading(false);
    }
  }

  async function confirmOrganisationDelete() {
    if (!orgDelete) return;
    setWorking(true);
    try {
      const result = await deletePlatformOrganisation(orgDelete.id);
      if (!result.success) {
        window.alert(`Could not delete the organisation: ${result.error}`);
        return;
      }
      if (result.warnings.length) {
        window.alert(
          `The organisation was deleted, but some records could not be removed:\n\n${result.warnings.join("\n")}`,
        );
      }
      window.location.reload();
    } catch {
      window.alert("Could not delete the organisation. Please try again.");
    } finally {
      setWorking(false);
      setOrgDelete(null);
    }
  }

  async function confirmSuspend() {
    if (!suspendTarget) return;
    setWorking(true);
    try {
      const result = await suspendPlatformAccount(suspendTarget.id, true);
      if (result.error) {
        window.alert(`Could not suspend the account: ${result.error}`);
        return;
      }
      window.location.reload();
    } catch {
      window.alert("Could not suspend the account. Please try again.");
    } finally {
      setWorking(false);
      setSuspendTarget(null);
    }
  }

  const resultCount = tab === "organizations" ? organizations.length : tab === "users" ? users.length : warehouses.length;

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-line bg-surface sticky top-0 z-40">
        <div className="mx-auto max-w-[1400px] px-5 py-4 sm:px-8 lg:py-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-brand">
              <ShieldCheck size={17} aria-hidden="true" />
              Platform administration
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl">Transaxis platform admin</h1>
            <p className="mt-1 text-sm text-ink-muted">Manage organisations, accounts, and platform-wide data.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
            <span className="text-xs text-ink-muted">Signed in as</span>
            <span className="font-medium text-ink">{adminEmail}</span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] px-5 py-8 sm:px-8 lg:py-10">

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-b border-line">
        <nav className="flex gap-1 overflow-x-auto" aria-label="Platform admin sections">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              aria-current={tab === item.id ? "page" : undefined}
              className={`border-b-2 px-4 py-3 text-sm font-medium whitespace-nowrap ${tab === item.id ? "border-brand text-ink" : "border-transparent text-ink-muted hover:text-ink"}`}
            >
              {item.label}
            </button>
          ))}
        </nav>
        {tab !== "overview" && (
          <button type="button" onClick={exportCsv} className="mb-2 inline-flex h-9 items-center gap-2 rounded-control border border-line px-3 text-sm font-medium text-ink hover:bg-sunken">
            <Download size={15} aria-hidden="true" /> Export CSV
          </button>
        )}
      </div>

      {tab === "overview" && (
        <>
          <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Business metrics">
            <MetricCard label="Organisations" value={String(data.metrics.organizations)} detail={`${data.metrics.newOrganizations30d} with a first member joined in the last 30 days`} icon={<Building2 size={19} />} />
            <MetricCard label="Registered accounts" value={String(data.metrics.users)} detail={`${data.metrics.newUsers30d} new accounts in the last 30 days`} icon={<Users size={19} />} />
            <MetricCard label="Active paid plans" value={String(data.metrics.paidOrganizations)} detail={`${data.metrics.trials} active demos · ${data.planCounts.free} on Free`} icon={<CreditCard size={19} />} />
            <MetricCard label="Estimated MRR" value={formatNaira(data.metrics.estimatedMrrKobo)} detail="Normalised from current plans, not collected revenue" icon={<TrendingUp size={19} />} />
          </section>

          <section className="mt-6 rounded-card border border-line bg-surface p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-ink">Current plan distribution</h2>
                <p className="mt-1 text-xs text-ink-muted">Effective plans after trial and subscription expiry.</p>
              </div>
              <span className="text-sm text-ink-muted">{data.metrics.warehouses} warehouses</span>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
              {PLAN_ORDER.map((plan) => (
                <div key={plan} className="rounded-control bg-sunken p-3">
                  <p className="text-xs text-ink-muted">{PLAN_META[plan].label}</p>
                  <p className="mt-1 text-2xl font-semibold text-ink">{data.planCounts[plan]}</p>
                </div>
              ))}
            </div>
          </section>

          <div className="mt-6 grid gap-6 xl:grid-cols-2">
            <section className="rounded-card border border-line bg-surface">
              <div className="flex items-center justify-between border-b border-line px-5 py-4">
                <h2 className="font-semibold text-ink">Recent organisations</h2>
                <button type="button" onClick={() => selectTab("organizations")} className="text-sm font-medium text-brand">View all</button>
              </div>
              <div className="divide-y divide-line">
                {data.organizations.slice(0, 6).map((org) => (
                  <div key={org.id} className="flex items-center justify-between gap-4 px-5 py-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{org.name}</p>
                      <p className="mt-1 text-xs text-ink-muted">First member joined {formatDate(org.joinedAt)}</p>
                    </div>
                    <PlanBadge org={org} />
                  </div>
                ))}
              </div>
            </section>
            <section className="rounded-card border border-line bg-surface">
              <div className="flex items-center justify-between border-b border-line px-5 py-4">
                <h2 className="font-semibold text-ink">Recent accounts</h2>
                <button type="button" onClick={() => selectTab("users")} className="text-sm font-medium text-brand">View all</button>
              </div>
              <div className="divide-y divide-line">
                {data.users.slice(0, 6).map((user) => (
                  <div key={user.id} className="flex items-center justify-between gap-4 px-5 py-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{user.name}</p>
                      <p className="mt-1 truncate text-xs text-ink-muted">{user.email}</p>
                    </div>
                    <p className="shrink-0 text-xs text-ink-muted">{formatDate(user.joinedAt)}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}

      {tab === "revenue" && (
        <>
          <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Revenue metrics">
            <MetricCard
              label="Revenue collected"
              value={formatNaira(revenue.totalCollectedKobo)}
              detail={
                revenue.testPayments > 0
                  ? `${revenue.paymentCount} real payment(s) · ${revenue.testPayments} test transaction(s) left out`
                  : `${revenue.paymentCount} payment(s) from ${revenue.payingOrganisations} organisation(s)`
              }
              icon={<TrendingUp size={19} />}
            />
            <MetricCard
              label="New subscriptions"
              value={String(revenue.newSubscriptions)}
              detail={`${revenue.renewals} renewal(s) · ${revenue.planChanges} plan change(s)`}
              icon={<CreditCard size={19} />}
            />
            <MetricCard
              label="Estimated MRR"
              value={formatNaira(data.metrics.estimatedMrrKobo)}
              detail="Normalised from current plans, not collected revenue"
              icon={<CalendarDays size={19} />}
            />
            <MetricCard
              label="Subscriptions ended"
              value={String(revenue.churned)}
              detail={
                revenue.churned > 0
                  ? "Did not renew — the reason is in the report below"
                  : "No subscription has ended without renewing"
              }
              icon={<AlertCircle size={19} />}
            />
          </section>

          <section className="mt-6 rounded-card border border-line bg-surface p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-ink">Revenue collected by month</h2>
                <p className="mt-1 text-xs text-ink-muted">
                  Money that actually arrived, from the billing audit trail. New
                  subscriptions and renewals are counted separately under each bar.
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-ink-muted">Total collected</p>
                <p className="mt-0.5 text-xl font-semibold text-ink">
                  {formatNaira(revenue.totalCollectedKobo)}
                </p>
              </div>
            </div>
            <div className="mt-5">
              <RevenueByMonthChart months={revenue.months} formatValue={formatNaira} />
            </div>
            {revenue.payments.length > 0 && (
              <p className="mt-3 text-xs leading-5 text-ink-muted">
                {`${formatNaira(revenue.recordedAmountKobo)} is from amounts recorded with the payment; ${formatNaira(revenue.derivedAmountKobo)} is from the price table, because those payments did not record an amount.`}
                {revenue.unknownAmountPayments > 0
                  ? ` ${revenue.unknownAmountPayments} payment(s) carried no plan or amount, so they are counted but contribute no money.`
                  : ""}
                {revenue.mismatchedPayments > 0
                  ? ` ${revenue.mismatchedPayments} payment(s) did not match the price for the plan and are shown as they were received.`
                  : ""}
                {revenue.testPayments > 0
                  ? ` ${revenue.testPayments} test transaction(s), worth ${formatNaira(revenue.testAmountKobo)}, are left out — they were checks against the checkout, not money that arrived.`
                  : ""}
              </p>
            )}
          </section>

          <div className="mt-6 grid gap-6 xl:grid-cols-2">
            <section className="rounded-card border border-line bg-surface p-5">
              <h2 className="text-base font-semibold text-ink">Revenue by plan</h2>
              <p className="mt-1 text-xs text-ink-muted">
                Which plans the money came from, and how many organisations bought them.
              </p>
              <div className="mt-5">
                <RevenueByPlanChart entries={revenue.byPlan} formatValue={formatNaira} />
              </div>
            </section>

            <section className="rounded-card border border-line bg-surface p-5">
              <h2 className="text-base font-semibold text-ink">Accounts and organisations by plan</h2>
              <p className="mt-1 text-xs text-ink-muted">
                How many organisations and how many accounts sit on each plan.
              </p>
              <div className="mt-5">
                <PlanHeadcountChart rows={planHeadcount} />
              </div>
            </section>
          </div>

          <section className="mt-6 rounded-card border border-line bg-surface">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <h2 className="font-semibold text-ink">Payment report</h2>
                <p className="mt-1 text-xs text-ink-muted">
                  Every recorded payment, who made it, and what it was for.
                </p>
              </div>
              <span className="text-sm text-ink-muted">{revenue.paymentCount} payment(s)</span>
            </div>
            {revenue.payments.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-ink-muted">
                No payments have been recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left">
                  <thead>
                    <tr className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                      <th className="px-5 py-3 font-medium">Organisation</th>
                      <th className="px-4 py-3 font-medium">Paid on</th>
                      <th className="px-4 py-3 font-medium">Plan</th>
                      <th className="px-4 py-3 font-medium">Cycle</th>
                      <th className="px-4 py-3 text-right font-medium">Amount</th>
                      <th className="px-4 py-3 font-medium">Kind</th>
                      <th className="px-5 py-3 font-medium">Reference</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {revenue.payments.map((payment) => (
                      <tr key={payment.id} className="text-sm">
                        <td className="px-5 py-3">
                          <p className="font-medium text-ink">{payment.orgName}</p>
                          <p className="mt-0.5 text-xs text-ink-muted">
                            {payment.organisationSize === 1
                              ? "1 account"
                              : `${payment.organisationSize} accounts`}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-ink-muted">{formatDate(payment.paidAt, true)}</td>
                        <td className="px-4 py-3">
                          {payment.plan ? (
                            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                              {PLAN_META[payment.plan].label}
                            </span>
                          ) : (
                            <span className="text-xs text-ink-faint">Not recorded</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-ink-muted">
                          {payment.cycle ? CYCLE_LABELS[payment.cycle] : "Not recorded"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`font-semibold ${
                              payment.isTest ? "text-ink-faint line-through" : "text-ink"
                            }`}
                          >
                            {payment.amountKobo > 0
                              ? formatNaira(payment.amountKobo)
                              : "Not recorded"}
                          </span>
                          {payment.isTest && (
                            <span className="mt-0.5 block text-xs text-ink-faint">
                              not counted
                            </span>
                          )}
                          {payment.amountSource === "price-table" && (
                            <span className="mt-0.5 block text-xs text-ink-faint">
                              from the price table
                            </span>
                          )}
                          {payment.amountMismatch && (
                            <span className="mt-0.5 block text-xs text-danger">
                              differs from the price
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="text-xs font-medium text-ink">
                            {payment.isTest
                              ? "Test transaction"
                              : payment.isNewSubscription
                                ? "New subscription"
                                : "Renewal"}
                          </span>
                          {payment.isPlanChange && (
                            <span className="mt-0.5 block text-xs text-ink-muted">
                              plan changed
                            </span>
                          )}
                          {payment.isCycleChange && (
                            <span className="mt-0.5 block text-xs text-ink-muted">
                              cycle changed
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-xs text-ink-muted">
                          {payment.reference ?? "Not recorded"}
                          {payment.source && (
                            <span className="mt-0.5 block text-ink-faint">
                              via {payment.source}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {revenue.churn.length > 0 && (
            <section className="mt-6 rounded-card border border-line bg-surface">
              <div className="border-b border-line px-5 py-4">
                <h2 className="font-semibold text-ink">Subscriptions that ended</h2>
                <p className="mt-1 text-xs text-ink-muted">
                  A subscription that stopped without renewing.
                </p>
              </div>
              <div className="divide-y divide-line">
                {revenue.churn.map((entry) => (
                  <div key={entry.id} className="flex items-center justify-between gap-4 px-5 py-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{entry.orgName}</p>
                      <p className="mt-1 text-xs text-ink-muted">
                        {`Ended ${formatDate(entry.endedAt)}${entry.plan ? ` · ${PLAN_META[entry.plan].label}` : ""}`}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-danger/10 px-2.5 py-1 text-xs font-medium text-danger">
                      {entry.reason ?? "Reason not recorded"}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {tab !== "overview" && (
        <section className="mt-6 rounded-card border border-line bg-surface">
          <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center">
            <label className="relative flex-1">
              <span className="sr-only">Search this section</span>
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" size={16} aria-hidden="true" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search names, emails, organisations, or locations" className="h-10 w-full rounded-control border border-line bg-canvas pl-9 pr-3 text-sm text-ink outline-none placeholder:text-ink-faint focus:border-brand" />
            </label>
            {tab === "organizations" && (
              <select aria-label="Filter by plan" value={planFilter} onChange={(event) => setPlanFilter(event.target.value as "all" | PlanId)} className="h-10 rounded-control border border-line bg-canvas px-3 text-sm text-ink">
                <option value="all">All plans</option>
                {PLAN_ORDER.map((plan) => <option key={plan} value={plan}>{PLAN_META[plan].label}</option>)}
              </select>
            )}
            <p className="text-sm text-ink-muted">{resultCount} record{resultCount === 1 ? "" : "s"}</p>
          </div>

          {tab === "organizations" && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] text-left text-sm">
                <thead className="bg-sunken text-xs text-ink-muted"><tr><th className="px-4 py-3 font-medium">Organisation</th><th className="px-4 py-3 font-medium">Owner/contact</th><th className="px-4 py-3 font-medium">Current plan</th><th className="px-4 py-3 font-medium">First member joined</th><th className="px-4 py-3 font-medium">Plan started</th><th className="px-4 py-3 font-medium">Expires</th><th className="px-4 py-3 font-medium">Team</th><th className="w-10"><span className="sr-only">Details</span></th></tr></thead>
                <tbody className="divide-y divide-line">
                  {organizations.map((org) => (
                    <Fragment key={org.id}>
                      <tr className="cursor-pointer hover:bg-sunken/50" onClick={() => setExpandedOrg(expandedOrg === org.id ? null : org.id)}>
                        <td className="px-4 py-4 font-medium text-ink">{org.name}</td>
                        <td className="px-4 py-4 text-ink-muted">{org.owners.length ? org.owners.map((owner) => <div key={owner.id}><p className="text-ink">{owner.name}</p><p className="mt-0.5 text-xs">{owner.email}</p></div>) : "No owner recorded"}</td>
                        <td className="px-4 py-4"><PlanBadge org={org} /></td>
                        <td className="px-4 py-4 text-ink-muted">{formatDate(org.joinedAt)}</td>
                        <td className="px-4 py-4 text-ink-muted">{formatDate(org.planStartedAt)}</td>
                        <td className="px-4 py-4 text-ink-muted">{org.expiresAt ? formatDate(org.expiresAt) : "Not applicable"}</td>
                        <td className="px-4 py-4 text-ink-muted">{org.teamSize}</td>
                        <td className="px-4 py-4">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                void openOrganisationDelete({ id: org.id, name: org.name });
                              }}
                              disabled={orgDeleteLoading}
                              title={`Delete ${org.name}`}
                              aria-label={`Delete ${org.name}`}
                              className="flex size-8 items-center justify-center rounded-control text-ink-muted hover:bg-sunken hover:text-danger disabled:opacity-50"
                            >
                              <Trash2 size={16} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={`${expandedOrg === org.id ? "Hide" : "Show"} details for ${org.name}`}
                              aria-expanded={expandedOrg === org.id}
                              onClick={(event) => {
                                event.stopPropagation();
                                setExpandedOrg(expandedOrg === org.id ? null : org.id);
                              }}
                              className="flex size-8 items-center justify-center rounded-control text-ink-muted hover:bg-sunken hover:text-ink"
                            >
                              <ChevronDown size={16} className={`transition-transform ${expandedOrg === org.id ? "rotate-180" : ""}`} aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                      {expandedOrg === org.id && (
                        <tr key={`${org.id}-details`} className="bg-sunken/40">
                          <td colSpan={8} className="px-5 py-5">
                            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                              <div><p className="text-xs text-ink-muted">First paid subscription</p><p className="mt-1 font-medium text-ink">{formatDate(org.firstPaidAt, true)}</p></div>
                              <div><p className="text-xs text-ink-muted">Most recent payment</p><p className="mt-1 font-medium text-ink">{formatDate(org.lastPaymentAt, true)}</p></div>
                              <div><p className="text-xs text-ink-muted">Billing cycle</p><p className="mt-1 font-medium capitalize text-ink">{org.billingCycle ?? "Not recorded"}</p></div>
                              <div><p className="text-xs text-ink-muted">Demo expiry</p><p className="mt-1 font-medium text-ink">{formatDate(org.trialEndsAt)}</p></div>
                            </div>
                            <div className="mt-5">
                              <p className="flex items-center gap-2 text-sm font-medium text-ink"><Warehouse size={15} aria-hidden="true" /> Warehouse locations</p>
                              {org.warehouses.length ? <div className="mt-3 grid gap-3 md:grid-cols-2">{org.warehouses.map((warehouse) => <div key={warehouse.id} className="rounded-control border border-line bg-surface p-3"><p className="font-medium text-ink">{warehouse.name}</p><p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted"><MapPin size={13} aria-hidden="true" />{warehouse.location || "Location not provided"}</p></div>)}</div> : <p className="mt-2 text-sm text-ink-muted">No warehouses recorded.</p>}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
              {organizations.length === 0 && <p className="p-8 text-center text-sm text-ink-muted">No organisations match this view.</p>}
            </div>
          )}

          {tab === "users" && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="bg-sunken text-xs text-ink-muted"><tr><th className="px-4 py-3 font-medium">User</th><th className="px-4 py-3 font-medium">Organisation</th><th className="px-4 py-3 font-medium">Role</th><th className="px-4 py-3 font-medium">Joined</th><th className="px-4 py-3 font-medium">Last sign-in</th><th className="px-4 py-3 font-medium">Email</th><th className="w-24"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody className="divide-y divide-line">{users.map((user) => <tr key={user.id}><td className="px-4 py-4"><p className="font-medium text-ink">{user.name}</p><p className="mt-0.5 text-xs text-ink-muted">{user.email}</p></td><td className="px-4 py-4 text-ink-muted">{user.orgName}</td><td className="px-4 py-4 capitalize text-ink-muted">{user.role}</td><td className="px-4 py-4 text-ink-muted">{formatDate(user.joinedAt)}</td><td className="px-4 py-4 text-ink-muted">{formatDate(user.lastSignInAt, true)}</td><td className="px-4 py-4"><span className={user.emailConfirmed ? "text-brand" : "text-warn"}>{user.emailConfirmed ? "Confirmed" : "Unconfirmed"}</span></td><td className="px-4 py-4"><div className="flex items-center justify-end gap-1"><button type="button" onClick={() => setSuspendTarget({ id: user.id, name: user.name })} title={`Suspend ${user.name}`} aria-label={`Suspend ${user.name}`} className="flex size-8 items-center justify-center rounded-control text-ink-muted hover:bg-sunken hover:text-warn"><AlertCircle size={16} aria-hidden="true" /></button><button type="button" onClick={() => setDeleteTarget({ id: user.id, name: user.name, email: user.email, isOwner: user.role === "owner" })} title={`Delete ${user.name}`} aria-label={`Delete ${user.name}`} className="flex size-8 items-center justify-center rounded-control text-ink-muted hover:bg-sunken hover:text-danger"><Trash2 size={16} aria-hidden="true" /></button></div></td></tr>)}</tbody>
              </table>
              {users.length === 0 && <p className="p-8 text-center text-sm text-ink-muted">No accounts match this search.</p>}
            </div>
          )}

          {tab === "warehouses" && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="bg-sunken text-xs text-ink-muted"><tr><th className="px-4 py-3 font-medium">Organisation</th><th className="px-4 py-3 font-medium">Warehouse</th><th className="px-4 py-3 font-medium">Location</th><th className="px-4 py-3 font-medium">Added</th></tr></thead>
                <tbody className="divide-y divide-line">{warehouses.map((warehouse) => <tr key={warehouse.id}><td className="px-4 py-4 font-medium text-ink">{warehouse.orgName}</td><td className="px-4 py-4 text-ink-muted">{warehouse.name}</td><td className="px-4 py-4 text-ink-muted"><span className="inline-flex items-center gap-1.5"><MapPin size={14} aria-hidden="true" />{warehouse.location || "Not provided"}</span></td><td className="px-4 py-4 text-ink-muted">{formatDate(warehouse.createdAt)}</td></tr>)}</tbody>
              </table>
              {warehouses.length === 0 && <p className="p-8 text-center text-sm text-ink-muted">No warehouses match this search.</p>}
            </div>
          )}
        </section>
      )}

      <p className="mt-5 flex items-center gap-2 text-xs leading-5 text-ink-faint"><CalendarDays size={14} aria-hidden="true" /> Dates use Africa/Lagos time. Missing historical payment dates stay marked “Not recorded”.</p>
      </main>

      <ConfirmDialog
        isOpen={deleteTarget !== null}
        title="Delete this account?"
        message={deleteTarget
          ? `Permanently delete ${deleteTarget.name} (${deleteTarget.email}).${deleteTarget.isOwner ? " They own an organisation, so their organisation and its records will be removed too if they are the only owner — along with the accounts of everybody else in it." : ""} This cannot be undone.`
          : ""}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
        loading={working}
      />

      {orgDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setOrgDelete(null)}
        >
          <div
            className="w-full max-w-lg rounded-card bg-surface p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={`Delete ${orgDelete.name}`}
          >
            <div className="flex items-center gap-2 text-lg font-semibold text-ink">
              <AlertCircle size={22} className="text-danger" aria-hidden="true" />
              Delete {orgDelete.name}?
            </div>

            <p className="mt-4 text-sm leading-6 text-ink-muted">
              This removes the organisation and every record belonging to it —
              warehouses, products, dispatches, stock movements, vehicles and
              audit logs. It cannot be undone.
            </p>

            {orgDelete.members.length > 0 && (
              <div className="mt-4 rounded-control border border-line">
                <p className="border-b border-line px-3.5 py-2.5 text-xs font-medium uppercase tracking-wide text-ink-muted">
                  People in this organisation
                </p>
                <ul className="divide-y divide-line">
                  {orgDelete.members.map((member) => (
                    <li key={member.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink">
                          {member.name ?? member.email ?? "Unnamed account"}
                        </p>
                        <p className="truncate text-xs text-ink-muted">
                          {member.email ?? "No address on file"}
                          {member.role ? ` · ${member.role}` : ""}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          member.isPlatformAdmin
                            ? "bg-brand-soft text-brand"
                            : "bg-danger/10 text-danger"
                        }`}
                      >
                        {member.isPlatformAdmin ? "Account kept" : "Account deleted"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {orgDelete.keptCount > 0 && (
              <p className="mt-3 text-xs leading-5 text-ink-muted">
                {orgDelete.keptCount === 1 ? "One account is" : `${orgDelete.keptCount} accounts are`}{" "}
                kept: they administer the platform, so removing them would lock
                everyone out of this panel. They are detached from the
                organisation instead.
              </p>
            )}

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setOrgDelete(null)}
                className="rounded-control border border-line px-4 py-2 text-sm font-medium text-ink hover:bg-sunken"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmOrganisationDelete}
                disabled={working}
                className="rounded-control bg-danger px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                {working ? "Working…" : "Delete organisation"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={suspendTarget !== null}
        title="Suspend this account?"
        message={suspendTarget
          ? `${suspendTarget.name} will be marked as suspended and will not be able to sign in until an administrator lifts the suspension.`
          : ""}
        onConfirm={confirmSuspend}
        onCancel={() => setSuspendTarget(null)}
        loading={working}
        variant="warning"
      />
    </div>
  );
}
