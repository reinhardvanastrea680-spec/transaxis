"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BrainCircuit,
  CheckCircle2,
  Clock,
  FileWarning,
  ListChecks,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";

import { decideApproval } from "@/lib/agent-tools";
import { receivePurchaseOrder } from "./actions";
import { LEVEL_DESCRIPTIONS, LEVEL_LABELS, type AuthorityLevel } from "@/lib/agent-policy";
import type { OperationsData } from "@/lib/operations-intelligence";

/**
 * The Operations Intelligence Centre.
 *
 * The order of the panels is deliberate:
 *
 *   1. What needs a person. The approval queue is first because it is the
 *      only part where somebody is blocked on somebody else.
 *   2. What the agents have been doing. So the automation is visible and can
 *      be trusted — an agent whose work nobody can see is an agent nobody
 *      can check.
 *   3. The work in progress. The tasks an agent handed to a person.
 *   4. The policy itself. Which actions run on their own, which need a
 *      person, and which are not permitted at all.
 *
 * Every decision an administrator takes here is recorded. Approving is not
 * a click that changes a number and leaves no trace.
 */
export function OperationsCentre({ data }: { data: OperationsData }) {
  const router = useRouter();
  const [working, setWorking] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [receiving, setReceiving] = useState<string | null>(null);
  const [receiptQuantities, setReceiptQuantities] = useState<Record<string, string>>({});
  const [receiptIds, setReceiptIds] = useState<Record<string, string>>({});

  async function decide(id: string, approve: boolean) {
    setWorking(id);
    try {
      const result = await decideApproval({ approvalId: id, approve });
      if (!result.ok) {
        window.alert(result.reason);
        return;
      }
      window.alert(result.reason);
      startTransition(() => router.refresh());
    } catch {
      window.alert("The decision could not be recorded. Please try again.");
    } finally {
      setWorking(null);
    }
  }

  async function receive(orderId: string) {
    const order = data.purchaseOrders.find((entry) => entry.id === orderId);
    const quantity = Number(receiptQuantities[orderId]);
    const remaining = order ? order.quantityOrdered - order.quantityReceived : 0;
    if (!order || !Number.isInteger(quantity) || quantity <= 0 || quantity > remaining) {
      window.alert(`Enter a whole quantity between 1 and ${remaining}.`);
      return;
    }

    const receiptId = receiptIds[orderId] ?? crypto.randomUUID();
    setReceiptIds((current) => ({ ...current, [orderId]: receiptId }));
    setReceiving(orderId);
    try {
      const result = await receivePurchaseOrder({
        receiptId,
        purchaseOrderId: orderId,
        quantity,
      });
      if (!result.ok) {
        window.alert(result.reason);
        return;
      }
      window.alert(result.reason);
      setReceiptQuantities((current) => ({ ...current, [orderId]: "" }));
      setReceiptIds((current) => {
        const next = { ...current };
        delete next[orderId];
        return next;
      });
      startTransition(() => router.refresh());
    } catch {
      window.alert("The receipt could not be recorded. Retry the same quantity to avoid duplicating stock.");
    } finally {
      setReceiving(null);
    }
  }

  if (!data.governanceReady) {
    return (
      <div className="mx-auto max-w-[760px] px-5 py-16 sm:px-8">
        <BrainCircuit className="text-brand" size={28} aria-hidden="true" />
        <h1 className="mt-5 text-2xl font-semibold text-ink">Operations intelligence</h1>
        <div className="mt-4 rounded-card border border-line bg-surface p-5">
          <p className="text-sm leading-7 text-ink-muted">{data.governanceNote}</p>
        </div>
        <div className="mt-6 rounded-card border border-line bg-surface p-5">
          <h2 className="font-semibold text-ink">What this page will show</h2>
          <ul className="mt-3 space-y-2 text-sm leading-6 text-ink-muted">
            <li>· The approvals waiting for a person, and what each one would do.</li>
            <li>· What every agent has done, and whether it was allowed to do it.</li>
            <li>· The work agents have handed to people, and what is overdue.</li>
            <li>· The authority level of every operation, and how often each was used.</li>
          </ul>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1240px] px-5 py-8 sm:px-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <BrainCircuit className="text-brand" size={22} aria-hidden="true" />
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
              Operations intelligence
            </h1>
          </div>
          <p className="mt-2 max-w-[720px] text-sm leading-6 text-ink-muted">
            What the agents have done, what they are waiting on, and what a person
            still has to decide. Routine work runs on its own; sensitive work
            waits here for a named approver.
          </p>
        </div>
      </header>

      <section className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5" aria-label="Operations metrics">
        <Metric
          label="Awaiting approval"
          value={data.counts.awaitingApproval}
          detail={data.counts.awaitingApproval > 0 ? "A person is blocking these" : "Nothing is waiting"}
          icon={<ShieldCheck size={19} />}
          tone={data.counts.awaitingApproval > 0 ? "attention" : "normal"}
        />
        <Metric
          label="Automated today"
          value={data.counts.automatedToday}
          detail="Actions the agents completed"
          icon={<Sparkles size={19} />}
        />
        <Metric
          label="Open tasks"
          value={data.counts.openTasks}
          detail={`${data.counts.overdueTasks} overdue`}
          icon={<ListChecks size={19} />}
        />
        <Metric
          label="Blocked actions"
          value={data.counts.blockedActions}
          detail="Refused by the policy"
          icon={<XCircle size={19} />}
        />
        <Metric
          label="Agents active"
          value={data.agentActivity.length}
          detail={
            data.agentActivity.length > 0
              ? data.agentActivity.map((entry) => entry.agent).join(", ")
              : "None yet"
          }
          icon={<BrainCircuit size={19} />}
        />
      </section>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* --- 1. The approval queue --- */}
        <section className="rounded-card border border-line bg-surface">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <div>
              <h2 className="font-semibold text-ink">Waiting for a decision</h2>
              <p className="mt-1 text-xs text-ink-muted">
                The agent has prepared these. Nothing has happened yet.
              </p>
            </div>
            <span className="rounded-full bg-brand-soft px-2.5 py-1 text-xs font-medium text-brand">
              {data.approvals.length}
            </span>
          </div>

          {data.approvals.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <CheckCircle2 className="mx-auto text-ink-faint" size={26} aria-hidden="true" />
              <p className="mt-3 text-sm text-ink-muted">
                Nothing is waiting for a decision. The agents have everything they
                need.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {data.approvals.map((approval) => (
                <div key={approval.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink">{approval.summary}</p>
                      <p className="mt-1 text-xs text-ink-muted">
                        {`Requested by ${approval.requestedBy} · ${new Date(
                          approval.createdAt,
                        ).toLocaleString("en-NG")}`}
                      </p>
                    </div>
                    <LevelBadge level={approval.level} />
                  </div>

                  {approval.reason && (
                    <p className="mt-3 rounded-control bg-sunken p-3 text-xs leading-5 text-ink-muted">
                      {approval.reason}
                    </p>
                  )}

                  {Object.keys(approval.payload).length > 0 && (
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-3">
                      {Object.entries(approval.payload).slice(0, 9).map(([key, value]) => (
                        <div key={key} className="min-w-0">
                          <dt className="truncate text-ink-faint">{key.replace(/_/g, " ")}</dt>
                          <dd className="truncate font-medium text-ink">
                            {typeof value === "object" ? JSON.stringify(value) : String(value)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  <div className="mt-4 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => decide(approval.id, true)}
                      disabled={working === approval.id || isPending}
                      className="inline-flex h-9 items-center gap-1.5 rounded-control bg-brand px-3.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      <CheckCircle2 size={15} aria-hidden="true" />
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => decide(approval.id, false)}
                      disabled={working === approval.id || isPending}
                      className="inline-flex h-9 items-center gap-1.5 rounded-control border border-line px-3.5 text-sm font-medium text-ink transition-colors hover:bg-sunken disabled:opacity-50"
                    >
                      <XCircle size={15} aria-hidden="true" />
                      Reject
                    </button>
                    {working === approval.id && (
                      <span className="text-xs text-ink-muted">Recording the decision…</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* --- 2. What the agents have been doing --- */}
        <section className="rounded-card border border-line bg-surface">
          <div className="border-b border-line px-5 py-4">
            <h2 className="font-semibold text-ink">Agent activity</h2>
            <p className="mt-1 text-xs text-ink-muted">
              Every action an agent has taken, and whether it was allowed to.
            </p>
          </div>

          {data.agentActivity.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <Sparkles className="mx-auto text-ink-faint" size={26} aria-hidden="true" />
              <p className="mt-3 text-sm text-ink-muted">No agent has run yet.</p>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {data.agentActivity.map((entry) => (
                <div key={entry.agent} className="px-5 py-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm font-medium text-ink">{entry.agent}</p>
                    <span className="text-xs text-ink-muted">{entry.total} action(s)</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Pill label={`${entry.executed} completed`} tone="good" />
                    {entry.awaiting > 0 && <Pill label={`${entry.awaiting} awaiting`} tone="attention" />}
                    {entry.blocked > 0 && <Pill label={`${entry.blocked} blocked`} tone="bad" />}
                  </div>
                  {entry.lastAt && (
                    <p className="mt-2 text-xs text-ink-faint">
                      Last active {new Date(entry.lastAt).toLocaleString("en-NG")}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-line px-5 py-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Recent actions
            </h3>
            {data.recentActions.length === 0 ? (
              <p className="mt-2 text-sm text-ink-muted">Nothing yet.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {data.recentActions.slice(0, 12).map((action) => (
                  <li key={action.id} className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-ink">{action.summary}</p>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {`${action.agent ?? "unknown"} · ${new Date(
                          action.proposedAt,
                        ).toLocaleString("en-NG")}`}
                      </p>
                      {action.reason && (
                        <p className="mt-1 text-xs leading-5 text-ink-faint">{action.reason}</p>
                      )}
                    </div>
                    <StatusPill status={action.status} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* --- Approved orders and physical receipt --- */}
      <section className="mt-6 rounded-card border border-line bg-surface">
        <div className="border-b border-line px-5 py-4">
          <h2 className="font-semibold text-ink">Approved purchase orders</h2>
          <p className="mt-1 text-xs leading-5 text-ink-muted">
            Approval records the order; it does not contact a supplier or add stock. Record only goods
            that have physically arrived. Each receipt posts one stock movement.
          </p>
        </div>

        {!data.purchaseOrdersReady ? (
          <p className="px-5 py-5 text-sm text-ink-muted">{data.purchaseOrdersNote}</p>
        ) : data.purchaseOrders.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-ink-muted">
            No approved purchase orders are waiting for delivery.
          </p>
        ) : (
          <div className="divide-y divide-line">
            {data.purchaseOrders.map((order) => {
              const remaining = order.quantityOrdered - order.quantityReceived;
              return (
                <div key={order.id} className="flex flex-col gap-4 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium text-ink">{order.productName}</p>
                      <StatusPill status={order.status} />
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">
                      {`Ordered ${order.quantityOrdered} ${order.unit} · received ${order.quantityReceived} · remaining ${remaining}`}
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      {`On hand ${order.onHand} · reorder at ${order.reorderLevel} · projected after remaining delivery ${order.onHand + remaining}`}
                    </p>
                    {order.onHand + remaining <= order.reorderLevel && (
                      <p className="mt-1 text-xs font-medium text-danger">
                        This approved order reaches the reorder point at most; it does not put stock above it.
                      </p>
                    )}
                    {order.note && <p className="mt-1 text-xs text-ink-faint">{order.note}</p>}
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="grid gap-1 text-xs text-ink-muted">
                      Receive quantity ({order.unit})
                      <input
                        type="number"
                        min={1}
                        max={remaining}
                        step={1}
                        value={receiptQuantities[order.id] ?? ""}
                        onChange={(event) => {
                          setReceiptQuantities((current) => ({ ...current, [order.id]: event.target.value }));
                          setReceiptIds((current) => {
                            const next = { ...current };
                            delete next[order.id];
                            return next;
                          });
                        }}
                        disabled={receiving === order.id || isPending}
                        className="h-9 w-36 rounded-control border border-line bg-surface px-3 text-sm text-ink"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void receive(order.id)}
                      disabled={receiving === order.id || isPending || !receiptQuantities[order.id]}
                      className="inline-flex h-9 items-center gap-1.5 rounded-control bg-brand px-3.5 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      {receiving === order.id ? "Recording…" : "Record receipt"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* --- 3. The work in progress --- */}
      <section className="mt-6 rounded-card border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h2 className="font-semibold text-ink">Work handed to people</h2>
            <p className="mt-1 text-xs text-ink-muted">
              Tasks an agent raised. A task closes on its evidence, not on
              somebody saying it is done.
            </p>
          </div>
          <span className="text-sm text-ink-muted">{data.tasks.length}</span>
        </div>

        {data.tasks.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-ink-muted">
            No tasks are open. The agents have not handed anything over.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wide text-ink-muted">
                  <th className="px-5 py-3 font-medium">Task</th>
                  <th className="px-4 py-3 font-medium">Assigned to</th>
                  <th className="px-4 py-3 font-medium">Priority</th>
                  <th className="px-4 py-3 font-medium">Due</th>
                  <th className="px-4 py-3 font-medium">Raised by</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.tasks.map((task) => (
                  <tr key={task.id} className="text-sm">
                    <td className="px-5 py-3">
                      <p className="font-medium text-ink">{task.title}</p>
                      {task.detail && (
                        <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">{task.detail}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-ink-muted">
                      {task.assigneeName ?? "Unassigned"}
                    </td>
                    <td className="px-4 py-3">
                      <PriorityPill priority={task.priority} />
                    </td>
                    <td className="px-4 py-3 text-ink-muted">
                      {task.dueAt ? new Date(task.dueAt).toLocaleDateString("en-NG") : "No deadline"}
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-muted">
                      {task.raisedByAgent ?? "A person"}
                    </td>
                    <td className="px-5 py-3">
                      <StatusPill status={task.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* --- 4. The policy --- */}
      <section className="mt-6 rounded-card border border-line bg-surface">
        <div className="border-b border-line px-5 py-4">
          <h2 className="font-semibold text-ink">What the agents are allowed to do</h2>
          <p className="mt-1 text-xs text-ink-muted">
            Every operation has an authority level. A business may tighten one for
            itself; it may not loosen a sensitive action into an unattended one,
            and it may not unlock a prohibition.
          </p>
        </div>

        <div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">
          {(["A", "B", "C", "D"] as AuthorityLevel[]).map((level) => {
            const forLevel = data.policy.filter((rule) => rule.level === level);
            return (
              <div key={level} className="rounded-control bg-sunken p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">{LEVEL_LABELS[level]}</span>
                  <span className="text-xs text-ink-muted">{forLevel.length}</span>
                </div>
                <p className="mt-1.5 text-xs leading-5 text-ink-muted">
                  {LEVEL_DESCRIPTIONS[level]}
                </p>
                <ul className="mt-3 space-y-1">
                  {forLevel.map((rule) => (
                    <li key={rule.key} className="text-xs leading-5 text-ink-muted">
                      <span className="text-ink">{rule.summary}</span>
                      {rule.counts.executed > 0 && (
                        <span className="ml-1 text-ink-faint">
                          ({rule.counts.executed} done)
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function Metric({
  label,
  value,
  detail,
  icon,
  tone = "normal",
}: {
  label: string;
  value: number | string;
  detail: string;
  icon: React.ReactNode;
  tone?: "normal" | "attention";
}) {
  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-ink-muted">{label}</span>
        <span className={tone === "attention" ? "text-brand" : "text-ink-faint"}>{icon}</span>
      </div>
      <p className="mt-2 text-2xl font-semibold text-ink">{value}</p>
      <p className="mt-1 text-xs leading-5 text-ink-muted">{detail}</p>
    </div>
  );
}

function LevelBadge({ level }: { level: AuthorityLevel }) {
  const tone =
    level === "A"
      ? "bg-ink-faint/10 text-ink-muted"
      : level === "B"
        ? "bg-brand-soft text-brand"
        : level === "C"
          ? "bg-brand/15 text-brand"
          : "bg-danger/10 text-danger";
  return (
    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${tone}`}>
      {LEVEL_LABELS[level]}
    </span>
  );
}

function StatusPill({ status }: { status: string }) {
  const map: Record<string, { label: string; tone: string }> = {
    executed: { label: "Completed", tone: "bg-ink-faint/10 text-ink-muted" },
    awaiting_approval: { label: "Awaiting approval", tone: "bg-brand-soft text-brand" },
    proposed: { label: "Prepared", tone: "bg-brand-soft text-brand" },
    prepared: { label: "Prepared", tone: "bg-brand-soft text-brand" },
    approved: { label: "Approved order", tone: "bg-brand-soft text-brand" },
    partially_received: { label: "Partially received", tone: "bg-brand-soft text-brand" },
    blocked: { label: "Blocked", tone: "bg-danger/10 text-danger" },
    failed: { label: "Failed", tone: "bg-danger/10 text-danger" },
    rejected: { label: "Rejected", tone: "bg-danger/10 text-danger" },
    pending: { label: "Pending", tone: "bg-ink-faint/10 text-ink-muted" },
    in_progress: { label: "In progress", tone: "bg-brand-soft text-brand" },
    overdue: { label: "Overdue", tone: "bg-danger/10 text-danger" },
    completed: { label: "Completed", tone: "bg-ink-faint/10 text-ink-muted" },
    cancelled: { label: "Cancelled", tone: "bg-ink-faint/10 text-ink-muted" },
  };
  const entry = map[status] ?? { label: status, tone: "bg-ink-faint/10 text-ink-muted" };
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${entry.tone}`}>
      {entry.label}
    </span>
  );
}

function PriorityPill({ priority }: { priority: string }) {
  if (priority === "urgent") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-danger/10 px-2 py-0.5 text-[11px] font-medium text-danger">
        <AlertCircle size={11} aria-hidden="true" />
        Urgent
      </span>
    );
  }
  if (priority === "high") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand">
        <FileWarning size={11} aria-hidden="true" />
        High
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-ink-faint/10 px-2 py-0.5 text-[11px] font-medium text-ink-muted">
      <Clock size={11} aria-hidden="true" />
      {priority === "low" ? "Low" : "Normal"}
    </span>
  );
}

function Pill({ label, tone }: { label: string; tone: "good" | "attention" | "bad" }) {
  const map = {
    good: "bg-ink-faint/10 text-ink-muted",
    attention: "bg-brand-soft text-brand",
    bad: "bg-danger/10 text-danger",
  };
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${map[tone]}`}>{label}</span>
  );
}
