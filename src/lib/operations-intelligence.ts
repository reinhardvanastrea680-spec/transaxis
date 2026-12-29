import { createClient } from "@/lib/supabase/server";
import { supabaseUrl } from "@/lib/supabase/server-keys";
import { createClient as createServiceClient, type SupabaseClient } from "@supabase/supabase-js";
import { can, type Capability } from "./permissions";
import { ACTION_REGISTRY, type AuthorityLevel } from "./agent-policy";

/**
 * The Operations Intelligence Centre's data.
 *
 * Everything here is the business's own records. Nothing is invented, and
 * nothing is counted that has not actually happened: an agent action is
 * counted from `agent_actions`, a pending approval from `approvals`, a task
 * from `tasks`.
 *
 * The governance tables are new. If they are not in the database yet — a
 * deployment that has not had its migration applied — the centre says so
 * plainly rather than showing empty panels that look like a quiet day.
 */

export type AgentActionSummary = {
  id: string;
  actionKey: string;
  summary: string;
  level: AuthorityLevel;
  status: string;
  reason: string | null;
  proposedAt: string;
  agent: string | null;
};

export type ApprovalSummary = {
  id: string;
  actionId: string;
  actionKey: string;
  summary: string;
  level: AuthorityLevel;
  reason: string | null;
  /** Who asked: an agent's name, or a person's name from their profile. */
  requestedBy: string;
  createdAt: string;
  payload: Record<string, unknown>;
};

export type TaskSummary = {
  id: string;
  title: string;
  detail: string | null;
  status: string;
  priority: string;
  dueAt: string | null;
  assignedTo: string | null;
  assigneeName: string | null;
  raisedByAgent: string | null;
  createdAt: string;
};

export type PurchaseOrderSummary = {
  id: string;
  productId: string;
  productName: string;
  unit: string;
  onHand: number;
  reorderLevel: number;
  quantityOrdered: number;
  quantityReceived: number;
  status: "approved" | "partially_received";
  note: string | null;
  createdAt: string;
};

export type OperationsData = {
  /** False when the governance tables are not in the database yet. */
  governanceReady: boolean;
  /** Why it is not ready, when it is not. */
  governanceNote: string | null;
  counts: {
    awaitingApproval: number;
    automatedToday: number;
    openTasks: number;
    overdueTasks: number;
    blockedActions: number;
  };
  approvals: ApprovalSummary[];
  recentActions: AgentActionSummary[];
  tasks: TaskSummary[];
  purchaseOrdersReady: boolean;
  purchaseOrdersNote: string | null;
  purchaseOrders: PurchaseOrderSummary[];
  /** What each agent has been doing, for the activity panel. */
  agentActivity: Array<{
    agent: string;
    total: number;
    executed: number;
    awaiting: number;
    blocked: number;
    lastAt: string | null;
  }>;
  /** The authority level of every action, so the policy is visible. */
  policy: Array<{
    key: string;
    summary: string;
    level: AuthorityLevel;
    counts: { proposed: number; executed: number; awaiting: number; blocked: number };
  }>;
};

export type OperationsResult =
  | { status: "ready"; data: OperationsData }
  | { status: "unauthenticated" }
  | { status: "forbidden" };

function serviceClient(): SupabaseClient | null {
  const url = supabaseUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createServiceClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/** The roles that may see the centre. */
const OPERATIONS_ROLES: Capability[] = ["audit.view", "inventory.manage"];

export async function getOperationsIntelligence(): Promise<OperationsResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { status: "unauthenticated" };

  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id, role")
    .eq("id", user.id)
    .maybeSingle();

  const orgId = profile?.org_id ?? "";
  const role = profile?.role ?? "staff";

  // The centre is for people who can see the operation and act on it. A
  // driver does not need it, and showing a driver the business's financial
  // exceptions would be wrong.
  const permitted = OPERATIONS_ROLES.some((capability) => can(role, capability));
  if (!permitted || !orgId) return { status: "forbidden" };

  const service = serviceClient();
  if (!service) {
    return {
      status: "ready",
      data: {
        governanceReady: false,
        governanceNote: "The server is not configured.",
        counts: {
          awaitingApproval: 0,
          automatedToday: 0,
          openTasks: 0,
          overdueTasks: 0,
          blockedActions: 0,
        },
        approvals: [],
        recentActions: [],
        tasks: [],
        purchaseOrdersReady: false,
        purchaseOrdersNote: "The purchase-order workflow is not available until migration 014 is applied.",
        purchaseOrders: [],
        agentActivity: [],
        policy: [],
      },
    };
  }

  // The governance tables are new. Check for them rather than assuming.
  const { error: probeError } = await service
    .from("agent_actions")
    .select("id")
    .eq("org_id", orgId)
    .limit(1);

  if (probeError) {
    return {
      status: "ready",
      data: {
        governanceReady: false,
        governanceNote:
          "The agent governance tables are not in the database yet. Apply supabase/agent_governance.sql and this page will come to life.",
        counts: {
          awaitingApproval: 0,
          automatedToday: 0,
          openTasks: 0,
          overdueTasks: 0,
          blockedActions: 0,
        },
        approvals: [],
        recentActions: [],
        tasks: [],
        purchaseOrdersReady: false,
        purchaseOrdersNote: "The purchase-order workflow is not available until migration 014 is applied.",
        purchaseOrders: [],
        agentActivity: [],
        policy: [],
      },
    };
  }

  const now = new Date();
  const dayStart = new Date(now);
  dayStart.setHours(0, 0, 0, 0);
  const today = dayStart.toISOString();

  const [actionsResult, approvalsResult, tasksResult, profilesResult, rulesResult, purchaseOrdersResult] =
    await Promise.all([
      service
        .from("agent_actions")
        .select("id, action_key, authority_level, status, reason, payload, proposed_at, run_id")
        .eq("org_id", orgId)
        .order("proposed_at", { ascending: false })
        .limit(200),
      service
        .from("approvals")
        .select("id, action_id, status, requested_by_agent, requested_by_user, reason, created_at")
        .eq("org_id", orgId)
        .eq("status", "pending")
        .order("created_at", { ascending: true }),
      service
        .from("tasks")
        .select(
          "id, title, detail, status, priority, due_at, assigned_to, raised_by_agent, created_at",
        )
        .eq("org_id", orgId)
        .in("status", ["pending", "in_progress", "overdue"])
        .order("due_at", { ascending: true, nullsFirst: false })
        .limit(100),
      service.from("profiles").select("id, full_name, role").eq("org_id", orgId),
      service.from("automation_rules").select("action_key, authority_level").eq("org_id", orgId),
      service
        .from("purchase_orders")
        .select("id, product_id, quantity_ordered, quantity_received, status, note, created_at")
        .eq("org_id", orgId)
        .in("status", ["approved", "partially_received"])
        .order("created_at", { ascending: true })
        .limit(100),
    ]);

  const actions = actionsResult.data ?? [];
  const approvals = approvalsResult.data ?? [];
  const tasks = tasksResult.data ?? [];
  const profiles = profilesResult.data ?? [];
  const rules = rulesResult.data ?? [];
  const purchaseOrderRows = purchaseOrdersResult.data ?? [];
  const purchaseOrdersReady = !purchaseOrdersResult.error;
  const purchaseOrdersNote = purchaseOrdersReady
    ? null
    : "Purchase-order tracking is not installed yet. Apply supabase/014_purchase_orders.sql before using approved orders.";
  const productIds = [...new Set(purchaseOrderRows.map((order) => order.product_id as string))];
  const [{ data: orderProducts }, { data: stockBalances }] = productIds.length
    ? await Promise.all([
        service.from("products").select("id, name, unit, reorder_level").eq("org_id", orgId).in("id", productIds),
        service.from("product_stock").select("product_id, quantity_on_hand").eq("org_id", orgId).in("product_id", productIds),
      ])
    : [
        { data: [] as Array<{ id: string; name: string; unit: string; reorder_level: number }> },
        { data: [] as Array<{ product_id: string; quantity_on_hand: number }> },
      ];
  const orderProductById = new Map((orderProducts ?? []).map((product) => [product.id, product]));
  const stockByProductId = new Map((stockBalances ?? []).map((stock) => [stock.product_id, stock.quantity_on_hand]));
  const purchaseOrders: PurchaseOrderSummary[] = purchaseOrderRows.flatMap((order) => {
    const product = orderProductById.get(order.product_id as string);
    if (!product) return [];
    return [{
      id: order.id as string,
      productId: order.product_id as string,
      productName: product.name,
      unit: product.unit,
      onHand: stockByProductId.get(product.id) ?? 0,
      reorderLevel: product.reorder_level,
      quantityOrdered: order.quantity_ordered as number,
      quantityReceived: order.quantity_received as number,
      status: order.status as PurchaseOrderSummary["status"],
      note: (order.note as string | null) ?? null,
      createdAt: order.created_at as string,
    }];
  });

  const nameById = new Map(
    profiles.map((profile) => [
      profile.id as string,
      (profile.full_name as string | null) ?? "Unnamed",
    ]),
  );

  const actionById = new Map(actions.map((action) => [action.id as string, action]));
  const ruleByAction = new Map(
    rules.map((rule) => [rule.action_key as string, rule.authority_level as AuthorityLevel]),
  );

  // The agent that made each action, through its run.
  const runIds = [...new Set(actions.map((a) => a.run_id).filter(Boolean))] as string[];
  const { data: runs } = runIds.length
    ? await service.from("agent_runs").select("id, agent").in("id", runIds)
    : { data: [] as Array<{ id: string; agent: string }> };
  const agentByRun = new Map((runs ?? []).map((run) => [run.id as string, run.agent as string]));

  const approvalsSummary: ApprovalSummary[] = approvals.map((approval) => {
    const action = actionById.get(approval.action_id as string);
    const key = (action?.action_key as string) ?? "unknown";
    const rule = ACTION_REGISTRY[key as keyof typeof ACTION_REGISTRY];
    return {
      id: approval.id as string,
      actionId: approval.action_id as string,
      actionKey: key,
      summary: rule?.summary ?? "An action waiting for approval.",
      level: (rule?.level ?? "C") as AuthorityLevel,
      reason: (approval.reason as string | null) ?? null,
      requestedBy:
        (approval.requested_by_agent as string | null) ??
        (approval.requested_by_user
          ? (nameById.get(approval.requested_by_user as string) ?? "A member of staff")
          : "Unknown"),
      createdAt: approval.created_at as string,
      payload: (action?.payload ?? {}) as Record<string, unknown>,
    };
  });

  const recentActions: AgentActionSummary[] = actions.slice(0, 40).map((action) => {
    const key = action.action_key as string;
    const rule = ACTION_REGISTRY[key as keyof typeof ACTION_REGISTRY];
    return {
      id: action.id as string,
      actionKey: key,
      summary: rule?.summary ?? "An action.",
      level: (action.authority_level as AuthorityLevel) ?? "C",
      status: action.status as string,
      reason: (action.reason as string | null) ?? null,
      proposedAt: action.proposed_at as string,
      agent: action.run_id ? (agentByRun.get(action.run_id as string) ?? null) : null,
    };
  });

  const tasksSummary: TaskSummary[] = tasks.map((task) => ({
    id: task.id as string,
    title: task.title as string,
    detail: (task.detail as string | null) ?? null,
    status: task.status as string,
    priority: task.priority as string,
    dueAt: (task.due_at as string | null) ?? null,
    assignedTo: (task.assigned_to as string | null) ?? null,
    assigneeName: task.assigned_to ? (nameById.get(task.assigned_to as string) ?? null) : null,
    raisedByAgent: (task.raised_by_agent as string | null) ?? null,
    createdAt: task.created_at as string,
  }));

  // The activity panel: what each agent has been doing.
  const byAgent = new Map<
    string,
    { agent: string; total: number; executed: number; awaiting: number; blocked: number; lastAt: string | null }
  >();
  for (const action of actions) {
    const agent = action.run_id ? (agentByRun.get(action.run_id as string) ?? "unknown") : "unknown";
    let entry = byAgent.get(agent);
    if (!entry) {
      entry = { agent, total: 0, executed: 0, awaiting: 0, blocked: 0, lastAt: null };
      byAgent.set(agent, entry);
    }
    entry.total += 1;
    if (action.status === "executed") entry.executed += 1;
    if (action.status === "awaiting_approval") entry.awaiting += 1;
    if (action.status === "blocked") entry.blocked += 1;
    if (!entry.lastAt || (action.proposed_at as string) > entry.lastAt) {
      entry.lastAt = action.proposed_at as string;
    }
  }

  // The policy table: every action, its level, and what has happened to it.
  const policy = Object.values(ACTION_REGISTRY).map((rule) => {
    const level = ruleByAction.get(rule.key) ?? rule.level;
    const forAction = actions.filter((action) => action.action_key === rule.key);
    return {
      key: rule.key,
      summary: rule.summary,
      level,
      counts: {
        proposed: forAction.filter((a) => a.status === "proposed").length,
        executed: forAction.filter((a) => a.status === "executed").length,
        awaiting: forAction.filter((a) => a.status === "awaiting_approval").length,
        blocked: forAction.filter((a) => a.status === "blocked").length,
      },
    };
  });

  const automatedToday = actions.filter(
    (action) => action.status === "executed" && (action.proposed_at as string) >= today,
  ).length;
  const overdueTasks = tasks.filter(
    (task) =>
      task.status === "overdue" ||
      (Boolean(task.due_at) && (task.due_at as string) < now.toISOString()),
  ).length;

  return {
    status: "ready",
    data: {
      governanceReady: true,
      governanceNote: null,
      counts: {
        awaitingApproval: approvalsSummary.length,
        automatedToday,
        openTasks: tasksSummary.length,
        overdueTasks,
        blockedActions: actions.filter((action) => action.status === "blocked").length,
      },
      approvals: approvalsSummary,
      recentActions,
      tasks: tasksSummary,
      purchaseOrdersReady,
      purchaseOrdersNote,
      purchaseOrders,
      agentActivity: [...byAgent.values()].sort((a, b) => b.total - a.total),
      policy,
    },
  };
}
