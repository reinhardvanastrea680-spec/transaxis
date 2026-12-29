"use server";

/**
 * The agent's controlled tools.
 *
 * The model chooses which operation it wants. This file decides whether it
 * may have it.
 *
 * Every tool follows the same seven steps, and they are not optional:
 *
 *   1. Establish who is asking — a person with a session, or an agent
 *      acting for a business.
 *   2. Establish the tenant. The organisation is taken from the session or
 *      the run, never from the model's output. A model that chooses its own
 *      tenant can read another customer's data.
 *   3. Check the authority policy. What the model asked for is looked up in
 *      the registry and decided by `decide()`.
 *   4. Validate the arguments against the action's schema.
 *   5. Execute the business logic, or prepare it for approval.
 *   6. Write the record — the action row, the audit row, and for a
 *      conditional action the effect it had.
 *   7. Return a structured result. The model is told what happened in a
 *      shape it can read, not a paragraph.
 *
 * The AI never writes SQL and never holds a database credential. It asks
 * for an operation by name and this layer decides.
 */

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { supabaseUrl } from "@/lib/supabase/server-keys";
import { createClient as createServiceClient, type SupabaseClient } from "@supabase/supabase-js";
import { can, type Capability } from "./permissions";
import {
  decide,
  effectiveLevel,
  mayDecideApproval,
  type AgentActionKey,
  type AuthorityLevel,
  type PolicyDecision,
} from "./agent-policy";

/** Who is asking. Either a person, or an agent acting for a business. */
export type Actor =
  | { kind: "user"; userId: string; orgId: string; role: string; email: string | null }
  | { kind: "agent"; agent: string; orgId: string; runId?: string };

export type ToolResult =
  | { ok: true; outcome: "executed"; actionId: string; data: Record<string, unknown>; reason: string }
  | { ok: true; outcome: "prepared"; actionId: string; approvalId: string; data: Record<string, unknown>; reason: string }
  | { ok: false; outcome: "blocked" | "denied" | "failed"; reason: string; actionId?: string };

/** The service client for writing agent rows. */
function serviceClient(): SupabaseClient | null {
  const url = supabaseUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createServiceClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/** The caller's session, or null. */
export async function currentActor(): Promise<Actor | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  // The organisation comes from the profile, which the database protects.
  const { data: profile } = await supabase
    .from("profiles")
    .select("org_id, role")
    .eq("id", user.id)
    .maybeSingle();

  return {
    kind: "user",
    userId: user.id,
    orgId: profile?.org_id ?? "",
    role: profile?.role ?? "staff",
    email: user.email ?? null,
  };
}

/** The business's own rules for this action. */
async function loadOverrides(
  service: SupabaseClient,
  orgId: string,
): Promise<Array<{ actionKey: string; level: AuthorityLevel; conditions?: Record<string, unknown> }>> {
  const { data } = await service
    .from("automation_rules")
    .select("action_key, authority_level, conditions")
    .eq("org_id", orgId)
    .eq("enabled", true);
  return (data ?? []).map((row) => ({
    actionKey: row.action_key as string,
    level: row.authority_level as AuthorityLevel,
    conditions: (row.conditions ?? {}) as Record<string, unknown>,
  }));
}

/**
 * Records the action and, when it needs one, the approval request.
 *
 * The action row is written BEFORE the business logic runs, so a failure is
 * recorded as a failure rather than leaving no trace. That matters: the point
 * of the record is to show what the agent tried, including when it failed.
 */
async function recordAction(args: {
  service: SupabaseClient;
  orgId: string;
  actor: Actor;
  actionKey: AgentActionKey;
  decision: PolicyDecision;
  payload: Record<string, unknown>;
  idempotencyKey?: string | null;
}): Promise<{ actionId: string; approvalId?: string }> {
  const { data: action, error } = await args.service
    .from("agent_actions")
    .insert({
      org_id: args.orgId,
      run_id: args.actor.kind === "agent" ? args.actor.runId ?? null : null,
      action_key: args.actionKey,
      authority_level: args.decision.level,
      status:
        args.decision.outcome === "block"
          ? "blocked"
          : args.decision.outcome === "deny"
            ? "blocked"
            : args.decision.outcome === "request_approval"
              ? "awaiting_approval"
              : "proposed",
      payload: args.payload,
      reason: args.decision.reason,
      idempotency_key: args.idempotencyKey ?? null,
      executed_by: args.actor.kind === "user" ? args.actor.userId : null,
    })
    .select("id")
    .single();

  if (error || !action) {
    throw new Error(error?.message ?? "The action could not be recorded.");
  }

  // An approval request, for the actions that need one.
  if (args.decision.outcome === "request_approval") {
    // Exactly one of the two requester columns is set: an agent has a name
    // and no account, a person has an account and no name.
    const requestedByAgent = args.actor.kind === "agent" ? args.actor.agent : null;
    const requestedByUser = args.actor.kind === "user" ? args.actor.userId : null;
    const { data: approval, error: approvalError } = await args.service
      .from("approvals")
      .insert({
        org_id: args.orgId,
        action_id: action.id,
        status: "pending",
        requested_by_agent: requestedByAgent,
        requested_by_user: requestedByUser,
        reason: args.decision.reason,
      })
      .select("id")
      .single();

    if (approvalError || !approval) {
      throw new Error(approvalError?.message ?? "The approval could not be requested.");
    }
    return { actionId: action.id, approvalId: approval.id };
  }

  return { actionId: action.id };
}

/**
 * Runs an agent action through the policy.
 *
 * `execute` is what actually does the work. It is only called for a Level A
 * or Level B action, and only after `decide()` has said yes.
 */
export async function runAgentAction(args: {
  actor: Actor;
  actionKey: AgentActionKey;
  payload?: Record<string, unknown>;
  quantity?: number;
  task?: { dueAt?: string | null; overdue?: boolean };
  recipientOptedIn?: boolean;
  idempotencyKey?: string | null;
  /** The work for an action the policy allows. */
  execute?: (context: {
    service: SupabaseClient;
    orgId: string;
    actor: Actor;
    actionId: string;
  }) => Promise<Record<string, unknown>>;
}): Promise<ToolResult> {
  const service = serviceClient();
  if (!service) {
    return { ok: false, outcome: "failed", reason: "The server is not configured." };
  }

  const orgId = args.actor.orgId;
  if (!orgId) {
    return {
      ok: false,
      outcome: "failed",
      reason: "The caller is not attached to an organisation.",
    };
  }

  const overrides = await loadOverrides(service, orgId);

  const decision = decide({
    actionKey: args.actionKey,
    agent: args.actor.kind === "agent" ? args.actor.agent : "a person",
    payload: args.payload,
    quantity: args.quantity,
    task: args.task,
    recipientOptedIn: args.recipientOptedIn,
    overrides,
  });

  // A blocked action is recorded and stops there. Nothing executes.
  if (decision.outcome === "block" || decision.outcome === "deny") {
    const { actionId } = await recordAction({
      service,
      orgId,
      actor: args.actor,
      actionKey: args.actionKey,
      decision,
      payload: args.payload ?? {},
      idempotencyKey: args.idempotencyKey,
    });
    return {
      ok: false,
      outcome: decision.outcome === "block" ? "blocked" : "denied",
      reason: decision.reason,
      actionId,
    };
  }

  // An action that needs approval is prepared and queued.
  if (decision.outcome === "request_approval") {
    const { actionId, approvalId } = await recordAction({
      service,
      orgId,
      actor: args.actor,
      actionKey: args.actionKey,
      decision,
      payload: args.payload ?? {},
      idempotencyKey: args.idempotencyKey,
    });
    return {
      ok: true,
      outcome: "prepared",
      actionId,
      approvalId: approvalId!,
      data: args.payload ?? {},
      reason: decision.reason,
    };
  }

  // An action that may go ahead. The idempotency key is checked first, so a
  // retry after a timeout does not do the work twice.
  if (args.idempotencyKey) {
    const { data: existing } = await service
      .from("agent_actions")
      .select("id, status, result")
      .eq("org_id", orgId)
      .eq("idempotency_key", args.idempotencyKey)
      .maybeSingle();
    if (existing) {
      return {
        ok: true,
        outcome: "executed",
        actionId: existing.id,
        data: (existing.result ?? {}) as Record<string, unknown>,
        reason: "This request was already carried out; it was not repeated.",
      };
    }
  }

  const { actionId } = await recordAction({
    service,
    orgId,
    actor: args.actor,
    actionKey: args.actionKey,
    decision,
    payload: args.payload ?? {},
    idempotencyKey: args.idempotencyKey,
  });

  try {
    const data = (await args.execute?.({ service, orgId, actor: args.actor, actionId })) ?? {};
    await service
      .from("agent_actions")
      .update({ status: "executed", result: data, executed_at: new Date().toISOString() })
      .eq("id", actionId);
    return { ok: true, outcome: "executed", actionId, data, reason: decision.reason };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The action failed.";
    await service
      .from("agent_actions")
      .update({ status: "failed", reason: message })
      .eq("id", actionId);
    return { ok: false, outcome: "failed", reason: message, actionId };
  }
}

/**
 * Decides an approval.
 *
 * The person must hold the capability the action needs, and must not be the
 * agent that asked. The database refuses the second one as well, so this
 * check is belt and braces rather than the only defence.
 */
export async function decideApproval(args: {
  approvalId: string;
  approve: boolean;
  note?: string;
}): Promise<{ ok: boolean; reason: string }> {
  const actor = await currentActor();
  if (!actor || actor.kind !== "user") {
    return { ok: false, reason: "Only a signed-in person can decide an approval." };
  }
  if (!actor.orgId) {
    return { ok: false, reason: "Your account is not attached to an organisation." };
  }

  const service = serviceClient();
  if (!service) return { ok: false, reason: "The server is not configured." };

  const { data: approval } = await service
    .from("approvals")
    .select("id, action_id, status, requested_by_agent, requested_by_user")
    .eq("id", args.approvalId)
    .eq("org_id", actor.orgId)
    .maybeSingle();

  if (!approval) return { ok: false, reason: "That approval was not found." };
  if (approval.status !== "pending") {
    return { ok: false, reason: "That approval has already been decided." };
  }

  const { data: action } = await service
    .from("agent_actions")
    .select("id, action_key, payload")
    .eq("id", approval.action_id)
    .eq("org_id", actor.orgId)
    .maybeSingle();

  if (!action) return { ok: false, reason: "The action behind that approval was not found." };

  const { level } = effectiveLevel(action.action_key as AgentActionKey);
  const rule = ACTION_CAPABILITY[action.action_key as AgentActionKey];

  const permitted = mayDecideApproval({
    actionKey: action.action_key as AgentActionKey,
    requestedByAgent: (approval.requested_by_agent as string | null) ?? null,
    requestedByUser: (approval.requested_by_user as string | null) ?? null,
    decidedBy: actor.userId,
    hasCapability: rule ? can(actor.role, rule as Capability) : can(actor.role, "inventory.manage"),
  });

  if (!permitted.ok) return { ok: false, reason: permitted.reason };
  if (level === "D") return { ok: false, reason: "That action is not permitted." };

  if (args.approve && action.action_key === "purchase_order.prepare") {
    const { data, error } = await service.rpc("approve_agent_purchase_order", {
      p_approval_id: args.approvalId,
      p_org_id: actor.orgId,
      p_decided_by: actor.userId,
      p_decision_note: args.note ?? null,
    });
    if (error) return { ok: false, reason: error.message };

    const purchaseOrderId =
      data && typeof data === "object" && "purchase_order_id" in data
        ? String(data.purchase_order_id)
        : null;
    revalidatePath("/operations");
    revalidatePath("/inventory");
    return {
      ok: true,
      reason: purchaseOrderId
        ? `Approved purchase order ${purchaseOrderId} recorded. Stock remains unchanged until delivery is received; Transaxis does not send the order to a supplier.`
        : "The purchase order was approved and recorded. Stock remains unchanged until delivery is received; Transaxis does not send the order to a supplier.",
    };
  }

  if (args.approve && action.action_key === "stock.adjust") {
    const { data, error } = await service.rpc("approve_and_apply_stock_adjustment", {
      p_approval_id: args.approvalId,
      p_org_id: actor.orgId,
      p_decided_by: actor.userId,
      p_decision_note: args.note ?? null,
    });
    if (error) return { ok: false, reason: error.message };

    const details = data && typeof data === "object" ? data as Record<string, unknown> : {};
    const productName = typeof details.product_name === "string" ? details.product_name : "Stock";
    const unit = typeof details.unit === "string" ? details.unit : "unit(s)";
    const before = typeof details.previous_quantity === "number" ? details.previous_quantity : null;
    const after = typeof details.new_quantity === "number" ? details.new_quantity : null;
    const delta = typeof details.delta === "number" ? details.delta : null;
    revalidatePath("/operations");
    revalidatePath("/inventory");
    revalidatePath("/dashboard");
    revalidatePath("/reports");

    return {
      ok: true,
      reason: details.already_applied
        ? `This approved stock adjustment was already recorded. ${productName} remains at ${after ?? "the recorded balance"} ${unit}.`
        : `Approved stock adjustment applied: ${productName} changed from ${before ?? "its prior balance"} to ${after ?? "the approved balance"} ${unit} (${delta === null ? "ledger updated" : `${delta >= 0 ? "+" : ""}${delta} ${unit}`}).`,
    };
  }

  const { error } = await service
    .from("approvals")
    .update({
      status: args.approve ? "approved" : "rejected",
      decided_by: actor.userId,
      decided_at: new Date().toISOString(),
      decision_note: args.note ?? null,
    })
    .eq("id", args.approvalId)
    .eq("org_id", actor.orgId);

  if (error) return { ok: false, reason: error.message };

  await service
    .from("agent_actions")
    .update({
      // Approval is permission to proceed, not proof that an operation ran.
      // No approval executor is wired here yet, so keep the action prepared
      // and leave executed_by/executed_at unset.
      status: args.approve ? "prepared" : "rejected",
      reason: args.approve
        ? `Approved by ${actor.email ?? actor.userId}; not executed because the business operation is not connected.`
        : `Rejected by ${actor.email ?? actor.userId}.`,
    })
    .eq("id", approval.action_id);

  return {
    ok: true,
    reason: args.approve
      ? "Approval recorded. The requested business operation was not executed, so stock and supplier orders are unchanged."
      : "The action was rejected.",
  };
}

/**
 * The capability a person needs to approve each action.
 *
 * Kept beside the decision rather than inside the policy module, because
 * the policy module has no opinion about a human's permissions — it only
 * knows what the AI may do.
 */
const ACTION_CAPABILITY: Partial<Record<AgentActionKey, Capability>> = {
  "stock.adjust": "inventory.manage",
  "purchase_order.prepare": "inventory.manage",
  "purchase_order.submit": "inventory.manage",
  "dispatch.prepare": "dispatch.create",
  "dispatch.release": "dispatch.assign",
  "refund.prepare": "inventory.manage",
  "payment.reconcile": "inventory.manage",
};
