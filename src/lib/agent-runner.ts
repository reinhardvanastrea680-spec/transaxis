"use server";

/**
 * The agent runner.
 *
 * This is where an AI agent actually operates the business, and where the
 * hybrid model is enforced in practice.
 *
 * The loop is the standard one — the model is given the business's situation
 * and a set of named operations; it asks for one; the server decides whether
 * it may have it; the result goes back to the model; repeat until it stops.
 *
 * What makes it safe is that the model never touches the database. It asks
 * for an operation by name. `runAgentAction` looks the operation up in the
 * authority policy, decides, and either executes it, queues it for approval,
 * or refuses it. The model is told what happened and continues from there.
 *
 * So an agent that decides to erase the audit log does not get to try. It
 * gets a refusal, and the refusal is on the record.
 */

import { createClient as createServiceClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseUrl } from "./supabase/server-keys";
import { runAgentAction, type Actor } from "./agent-tools";
import { ACTION_REGISTRY, type AgentActionKey } from "./agent-policy";

/** How many times the model may ask for an operation in one run. */
const MAX_TOOL_ROUNDS = 6;

/** The result of one agent run. */
export type AgentRunResult = {
  runId: string | null;
  status: "completed" | "failed" | "unavailable";
  /** What the agent wants to tell the person. */
  summary: string;
  /** What it did, and what it was allowed to do. */
  actions: Array<{
    actionKey: string;
    outcome: string;
    reason: string;
  }>;
  /** Anything it asked for but could not have. */
  pendingApprovals: number;
};

/** The tools the model may call. Each maps to an action key in the policy. */
type ToolSpec = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

const TOOLS: ToolSpec[] = [
  {
    type: "function",
    function: {
      name: "read_stock",
      description:
        "Read the stock levels for this organisation, with each product's reorder level. Use this before suggesting or preparing a replenishment.",
      parameters: {
        type: "object",
        properties: {
          productName: {
            type: "string",
            description: "The product to read. Omit to read every product.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_dispatches",
      description: "Read the dispatches in progress, with their status.",
      parameters: {
        type: "object",
        properties: {
          status: {
            type: "string",
            description: "Optional status to filter by, for example 'in_transit'.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_tasks",
      description: "List the tasks that are open, and which are overdue.",
      parameters: {
        type: "object",
        properties: {
          overdueOnly: {
            type: "boolean",
            description: "When true, return only the tasks that are past their due time.",
          },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "raise_followup",
      description:
        "Create a task for a person to follow up on something. Use this for anything that needs a human to act but does not need a decision.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "What needs doing, in one line." },
          detail: { type: "string", description: "The context somebody needs to act." },
          assignedTo: {
            type: "string",
            description: "The profile id of the person responsible. Use list_tasks or read_dispatches to find it.",
          },
          dueAt: { type: "string", description: "The deadline, as an ISO timestamp." },
          priority: {
            type: "string",
            enum: ["low", "normal", "high", "urgent"],
            description: "How urgent the follow-up is.",
          },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "raise_alert",
      description:
        "Raise an alert about something that looks wrong, such as stock that cannot cover the dispatches already committed.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "A short title for the alert." },
          body: { type: "string", description: "What is wrong and what it affects." },
        },
        required: ["title", "body"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "adjust_stock",
      description:
        "Correct an inventory balance to the quantity that is physically present. A person's approval applies one audited adjustment movement to the stock ledger; it does not create a supplier order.",
      parameters: {
        type: "object",
        properties: {
          productId: { type: "string", description: "The product whose balance is wrong." },
          newQuantity: { type: "number", description: "The quantity that is actually there." },
          reason: { type: "string", description: "Why the balance is wrong." },
        },
        required: ["productId", "newQuantity", "reason"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "prepare_purchase_order",
      description:
        "Prepare an internal replenishment order for products that are running low. A person must approve it; approval records an order but does not contact a supplier or increase on-hand stock. A person records the physical delivery to add stock.",
      parameters: {
        type: "object",
        properties: {
          productId: { type: "string", description: "The product to order." },
          quantity: {
            type: "number",
            description: "Units to order, not a target on-hand balance. If the request says above reorder level without a target or agreed buffer, ask instead of guessing.",
          },
          note: { type: "string", description: "Why this order is needed." },
        },
        required: ["productId", "quantity"],
      },
    },
  },
];

/** The tool name to the policy action key. */
const TOOL_TO_ACTION: Record<string, AgentActionKey> = {
  read_stock: "stock.read",
  read_dispatches: "dispatch.read",
  list_tasks: "task.read",
  raise_followup: "followup.raise",
  raise_alert: "alert.raise",
  adjust_stock: "stock.adjust",
  prepare_purchase_order: "purchase_order.prepare",
};

function serviceClient(): SupabaseClient | null {
  const url = supabaseUrl();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createServiceClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/** The business's situation, as the agent sees it. */
async function businessSnapshot(service: SupabaseClient, orgId: string) {
  const [stock, products, dispatches, tasks, members] = await Promise.all([
    // The balance lives in the stock view, not on the product row. `products`
    // carries the reorder level; `product_stock` carries what is on hand.
    service
      .from("product_stock")
      .select("product_id, org_id, name, sku, quantity_on_hand")
      .eq("org_id", orgId)
      .limit(200),
    service
      .from("products")
      .select("id, name, sku, unit, reorder_level")
      .eq("org_id", orgId)
      .limit(200),
    service
      .from("dispatches")
      .select("id, status, customer_name, created_at, assigned_to")
      .eq("org_id", orgId)
      .limit(100),
    service
      .from("tasks")
      .select("id, title, status, priority, due_at, assigned_to")
      .eq("org_id", orgId)
      .in("status", ["pending", "in_progress", "overdue"])
      .limit(100),
    service.from("profiles").select("id, full_name, role").eq("org_id", orgId).limit(100),
  ]);

  return {
    stock: stock.data ?? [],
    products: products.data ?? [],
    dispatches: dispatches.data ?? [],
    tasks: tasks.data ?? [],
    members: members.data ?? [],
  };
}

/** The system prompt. It states the rules to the model in the model's terms. */
function systemPrompt(snapshot: Awaited<ReturnType<typeof businessSnapshot>>): string {
  const policy = Object.values(ACTION_REGISTRY)
    .map((rule) => `- ${rule.key} [level ${rule.level}]: ${rule.summary}`)
    .join("\n");

  // The balance is on the stock view; the reorder level is on the product.
  const reorderByProduct = new Map(
    snapshot.products.map((product) => [product.id as string, product.reorder_level as number]),
  );
  const lowStock = snapshot.stock
    .filter((row) => {
      const level = reorderByProduct.get(row.product_id as string);
      return (
        typeof level === "number" &&
        typeof row.quantity_on_hand === "number" &&
        row.quantity_on_hand <= level
      );
    })
    .map(
      (row) =>
        `- ${row.name}: ${row.quantity_on_hand} on hand, reorder at ${reorderByProduct.get(
          row.product_id as string,
        )} (id ${row.product_id})`,
    );

  const activeDispatches = snapshot.dispatches
    .filter((dispatch) => dispatch.status !== "delivered" && dispatch.status !== "cancelled")
    .map((dispatch) => `- ${dispatch.customer_name}: ${dispatch.status} (id ${dispatch.id})`);

  const openTasks = snapshot.tasks
    .map(
      (task) =>
        `- ${task.title} (${task.status}, priority ${task.priority}, due ${task.due_at ?? "none"})`,
    );

  const people = snapshot.members
    .map((member) => `- ${member.full_name ?? "Unnamed"} — ${member.role} (id ${member.id})`)
    .join("\n");

  return [
    "You are the Transaxis operations agent. You run inside a logistics business and you do its routine administrative work.",
    "",
    "HOW YOU WORK",
    "- Look before you act. Read the stock, the dispatches or the tasks first when the answer depends on them.",
    "- Do the routine work yourself. Raise follow-ups, alerts and reports directly.",
    "- For replenishment, the quantity is how many units to order, not the desired on-hand balance. If someone asks to go above the reorder level but gives no target or agreed buffer, ask for that target instead of guessing or ordering exactly up to the threshold.",
    "- Sensitive actions require a person's approval; the server decides whether an operation runs, waits, or is refused.",
    "- Approval creates an internal purchase-order record only. It does not contact a supplier and does not change on-hand stock; a person records the physical delivery.",
    "- If a tool is refused, do not try to work around it and do not call it again. Say plainly that it was refused and why.",
    "- Never invent an id, a quantity, a price or a person's name. Use the ids from the records.",
    "- Be brief. One short paragraph of what you did and what needs a person.",
    "",
    "THE OPERATIONS YOU MAY ASK FOR",
    policy,
    "",
    "WHAT THE BUSINESS LOOKS LIKE RIGHT NOW",
    `Products: ${snapshot.products.length} (${snapshot.stock.length} with a stock balance)`,
    lowStock.length ? "At or below the reorder level:\n" + lowStock.join("\n") : "None are below their reorder level.",
    `Dispatches: ${snapshot.dispatches.length}`,
    activeDispatches.length ? "Not yet finished:\n" + activeDispatches.join("\n") : "None are outstanding.",
    `Open tasks: ${snapshot.tasks.length}`,
    openTasks.length ? openTasks.join("\n") : "None are open.",
    "People in this organisation:",
    people || "- (none recorded)",
  ].join("\n");
}

/**
 * Runs an agent.
 *
 * `request` is what the person asked for, in their own words.
 */
export async function runAgent(args: {
  actor: Actor;
  request: string;
  trigger?: string;
  model?: string;
  baseUrl?: string;
  apiKey?: string;
  fetcher?: typeof fetch;
}): Promise<AgentRunResult> {
  const service = serviceClient();
  if (!service || !args.actor.orgId) {
    return {
      runId: null,
      status: "unavailable",
      summary: "The agent is not available on this server.",
      actions: [],
      pendingApprovals: 0,
    };
  }

  const apiKey = args.apiKey ?? process.env.OPENAI_API_KEY;
  const model = args.model ?? process.env.OPENAI_MODEL ?? "gpt-4o-mini";
  const base = (args.baseUrl ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1").replace(
    /\/+$/,
    "",
  );
  const endpoint = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;

  const snapshot = await businessSnapshot(service, args.actor.orgId);

  // The run is recorded before the model is called, so a run that fails
  // still leaves a trace of what was attempted.
  const { data: run } = await service
    .from("agent_runs")
    .insert({
      org_id: args.actor.orgId,
      agent: "operations",
      trigger: args.trigger ?? "manual",
      model,
      status: "running",
      input: { request: args.request.slice(0, 4_000) },
      created_by: args.actor.kind === "user" ? args.actor.userId : null,
    })
    .select("id")
    .single();

  if (!apiKey) {
    // No model configured. The run is still recorded, so the panel shows the
    // attempt rather than nothing.
    await service
      .from("agent_runs")
      .update({
        status: "failed",
        error: "No model provider is configured.",
        finished_at: new Date().toISOString(),
      })
      .eq("id", run?.id ?? "");
    return {
      runId: run?.id ?? null,
      status: "unavailable",
      summary:
        "No model provider is configured for this server, so the agent could not be started.",
      actions: [],
      pendingApprovals: 0,
    };
  }

  const messages: Array<Record<string, unknown>> = [
    { role: "system", content: systemPrompt(snapshot) },
    { role: "user", content: args.request },
  ];

  const taken: AgentRunResult["actions"] = [];
  let pendingApprovals = 0;
  let finalText = "";

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    let response: Response;
    try {
      response = await (args.fetcher ?? fetch)(endpoint, {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          model,
          messages,
          tools: TOOLS,
          tool_choice: "auto",
          temperature: 0.1,
          max_tokens: 1_200,
        }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      await finish(service, run?.id, "failed", "The model provider could not be reached.", taken);
      return {
        runId: run?.id ?? null,
        status: "failed",
        summary: "The model provider could not be reached.",
        actions: taken,
        pendingApprovals,
      };
    }

    if (!response.ok) {
      // The provider's own answer is the only thing that makes this
      // diagnosable — 401 says the key, 400 says the payload, 429 says the
      // rate limit. It goes on the run's record, not into the void.
      const detail = (await response.text().catch(() => "")).slice(0, 300);
      await finish(
        service,
        run?.id,
        "failed",
        `The model provider returned ${response.status}. ${detail}`,
        taken,
      );
      return {
        runId: run?.id ?? null,
        status: "failed",
        summary: `The model provider returned an error (${response.status}).`,
        actions: taken,
        pendingApprovals,
      };
    }

    const payload = (await response.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{
            id: string;
            function: { name: string; arguments: string };
          }>;
        };
      }>;
    };

    const message = payload.choices?.[0]?.message;
    const toolCalls = message?.tool_calls ?? [];

    if (toolCalls.length === 0) {
      finalText = (message?.content ?? "").trim();
      break;
    }

    messages.push({
      role: "assistant",
      content: message?.content ?? null,
      tool_calls: toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.function.name, arguments: call.function.arguments },
      })),
    });

    // Each tool call goes through the policy. The model does not get to
    // choose the outcome.
    for (const call of toolCalls) {
      const actionKey = TOOL_TO_ACTION[call.function.name];
      if (!actionKey) {
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: "That operation is not available.",
        });
        continue;
      }

      // The tool's own arguments, kept separate from the run's arguments.
      // The tenant comes from the actor and is never taken from the model's
      // output — a model that could choose its own tenant could read
      // another customer's data.
      let toolArgs: Record<string, unknown> = {};
      try {
        toolArgs = JSON.parse(call.function.arguments || "{}");
      } catch {
        toolArgs = {};
      }

      const result = await runAgentAction({
        actor: { kind: "agent", agent: "operations", orgId: args.actor.orgId, runId: run?.id },
        actionKey,
        payload: toolArgs,
        idempotencyKey: `${run?.id ?? "run"}:${call.id}`,
        execute: async (context) =>
          executeTool(
            call.function.name,
            toolArgs,
            context.service,
            context.orgId,
          ),
      });

      taken.push({
        actionKey,
        outcome: result.outcome,
        reason: result.reason,
      });
      if (result.outcome === "prepared") pendingApprovals += 1;

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify({
          outcome: result.outcome,
          reason: result.reason,
          data: "data" in result ? result.data : undefined,
        }),
      });
    }
  }

  if (!finalText) {
    finalText =
      pendingApprovals > 0
        ? `The agent finished with ${pendingApprovals} item(s) waiting for a person's approval.`
        : "The agent finished its work.";
  }

  await finish(service, run?.id, "completed", finalText, taken);

  return {
    runId: run?.id ?? null,
    status: "completed",
    summary: finalText,
    actions: taken,
    pendingApprovals,
  };
}

async function finish(
  service: SupabaseClient,
  runId: string | undefined,
  status: "completed" | "failed",
  output: string,
  actions: AgentRunResult["actions"],
) {
  if (!runId) return;
  await service
    .from("agent_runs")
    .update({
      status,
      output: { summary: output, actions },
      finished_at: new Date().toISOString(),
    })
    .eq("id", runId);
}

/**
 * The actual work behind each tool.
 *
 * Only the tools the policy allows to run unattended reach this function.
 * A Level C action is handled by its approval workflow. An approved stock
 * correction writes a signed movement to the ledger. Purchase-order approval
 * creates an internal order; stock changes only when physical delivery is
 * recorded. Other Level C actions remain prepared until their executor exists.
 */
async function executeTool(
  tool: string,
  args: Record<string, unknown>,
  service: SupabaseClient,
  orgId: string,
): Promise<Record<string, unknown>> {
  switch (tool) {
    case "read_stock": {
      // The view carries the balance; the product carries the reorder level.
      const query = service
        .from("product_stock")
        .select("product_id, org_id, name, sku, quantity_on_hand")
        .eq("org_id", orgId);
      if (typeof args.productName === "string" && args.productName.trim()) {
        query.ilike("name", `%${args.productName.trim()}%`);
      }
      const { data } = await query.limit(200);
      const { data: products } = await service
        .from("products")
        .select("id, name, unit, reorder_level")
        .eq("org_id", orgId);
      const reorderByProduct = new Map(
        (products ?? []).map((product) => [
          product.id as string,
          product.reorder_level as number,
        ]),
      );
      return {
        stock: (data ?? []).map((row) => ({
          ...row,
          reorder_level: reorderByProduct.get(row.product_id as string) ?? null,
        })),
      };
    }

    case "read_dispatches": {
      const query = service
        .from("dispatches")
        .select("id, status, customer_name, created_at, assigned_to")
        .eq("org_id", orgId);
      if (typeof args.status === "string" && args.status.trim()) {
        query.eq("status", args.status.trim());
      }
      const { data } = await query.limit(100);
      return { dispatches: data ?? [] };
    }

    case "list_tasks": {
      const query = service
        .from("tasks")
        .select("id, title, status, priority, due_at, assigned_to")
        .eq("org_id", orgId)
        .in("status", ["pending", "in_progress", "overdue"]);
      const { data } = await query.limit(100);
      const now = Date.now();
      const tasks = (data ?? []).map((task) => ({
        ...task,
        overdue: Boolean(task.due_at) && new Date(task.due_at as string).getTime() < now,
      }));
      return {
        tasks: args.overdueOnly === true ? tasks.filter((task) => task.overdue) : tasks,
      };
    }

    case "raise_followup": {
      const { data, error } = await service
        .from("tasks")
        .insert({
          org_id: orgId,
          title: String(args.title ?? "Follow-up"),
          detail: args.detail ? String(args.detail) : null,
          assigned_to: args.assignedTo ? String(args.assignedTo) : null,
          raised_by_agent: "operations",
          status: "pending",
          priority: (args.priority as string) ?? "normal",
          due_at: args.dueAt ? String(args.dueAt) : null,
        })
        .select("id, title")
        .single();
      if (error) throw new Error(error.message);
      return { task: data };
    }

    case "raise_alert": {
      const { data, error } = await service
        .from("notifications")
        .insert({
          org_id: orgId,
          recipient: null,
          channel: "in_app",
          kind: "agent_alert",
          title: String(args.title ?? "Alert"),
          body: args.body ? String(args.body) : null,
        })
        .select("id, title")
        .single();
      if (error) throw new Error(error.message);
      return { alert: data };
    }

    default: {
      // Any Level C operation reaching this fallback is only prepared. Its
      // approval handler must implement a real effect before it can be called
      // executed.
      return { prepared: true, tool };
    }
  }
}
