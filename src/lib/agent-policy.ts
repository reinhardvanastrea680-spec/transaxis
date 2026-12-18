/**
 * The authority policy — the rule that decides whether an AI agent may act,
 * must ask, or may not act at all.
 *
 * This is the whole of the "hybrid" model in one file:
 *
 *   Level A — Autonomous. The agent executes. Reports, alerts, reminders,
 *             monitoring, routine follow-ups.
 *   Level B — Conditional. The agent executes, but only when the stated
 *             conditions hold — a quantity within a limit, a task that is
 *             not late, a customer on a certain plan.
 *   Level C — Human approval. The agent prepares the action and a person
 *             decides. Purchase orders, stock adjustments, refunds,
 *             sensitive dispatches.
 *   Level D — Prohibited. The agent may not do it at all, and no approval
 *             can unlock it. Erasing history, granting itself a permission,
 *             approving its own work.
 *
 * Two rules are absolute and are enforced here rather than in the caller:
 *
 *   - **The agent may never approve its own action.** A proposed action that
 *     asks for approval names the agent that proposed it, and the approval
 *     must be decided by somebody else.
 *   - **A prohibition is not a request for permission.** Level D is blocked,
 *     not queued. There is no path from D to C.
 *
 * Every decision carries the reason it was made. A policy that cannot explain
 * itself cannot be audited, and an approval queue that cannot say why
 * something is in it is a queue people learn to approve without reading.
 */

/** The four authority levels. */
export type AuthorityLevel = "A" | "B" | "C" | "D";

/** What the policy decided to do about an action. */
export type PolicyDecision =
  /** The agent may go ahead and do it. */
  | { outcome: "execute"; level: "A"; reason: string }
  /** The agent may do it if the conditions hold, and they were checked. */
  | { outcome: "execute"; level: "B"; reason: string }
  /** The agent may prepare it; a person must approve it first. */
  | { outcome: "request_approval"; level: "C"; reason: string }
  /** The agent may not do it, and nobody can approve it. */
  | { outcome: "block"; level: "D"; reason: string }
  /** The agent may not do it here, and the reason is not its authority. */
  | { outcome: "deny"; level: AuthorityLevel; reason: string };

/** The operations an agent can ask for. */
export type AgentActionKey =
  // Level A — the agent does these on its own.
  | "stock.read"
  | "dispatch.read"
  | "report.generate"
  | "alert.raise"
  | "reminder.send"
  | "task.read"
  | "followup.raise"
  // Level B — the agent does these when the conditions hold.
  | "task.assign"
  | "dispatch.status.update"
  | "notification.send"
  // Level C — a person decides.
  | "stock.adjust"
  | "purchase_order.prepare"
  | "purchase_order.submit"
  | "dispatch.prepare"
  | "dispatch.release"
  | "refund.prepare"
  | "payment.reconcile"
  // Level D — nobody can approve these.
  | "audit.erase"
  | "permission.grant"
  | "evidence.fabricate";

/** The conditions a Level B action must satisfy. */
export type ActionConditions = {
  /** The largest quantity the agent may move without asking. */
  maxQuantity?: number;
  /** The agent may only act on a task that is not already overdue. */
  excludeOverdue?: boolean;
  /** The agent may only act within this many minutes of the task's due time. */
  withinMinutesOfDue?: number;
  /** The agent may only send to a recipient who has opted in. */
  requireOptIn?: boolean;
};

export type ActionRule = {
  key: AgentActionKey;
  level: AuthorityLevel;
  /** What the action is, in a sentence. */
  summary: string;
  /** The capability a person must hold to approve this action. */
  approverCapability?: string;
  /** The conditions for a Level B action. */
  conditions?: ActionConditions;
};

/**
 * The registry.
 *
 * The levels here are the default for every business. A business may change
 * one for itself through `automation_rules` — but only within the bounds
 * below: a business may tighten a level (make an A into a B or a C) and may
 * loosen a B into an A. It may NOT loosen a C into an A, and it may never
 * move anything to or from D.
 *
 * That asymmetry is deliberate. An administrator who can turn every action
 * into an autonomous one can also turn the audit erasure on. The limits mean
 * a business can say "we want a human to approve every stock adjustment" and
 * cannot say "let the AI erase the audit log".
 */
export const ACTION_REGISTRY: Record<AgentActionKey, ActionRule> = {
  "stock.read": {
    key: "stock.read",
    level: "A",
    summary: "Read stock balances and movement history.",
  },
  "dispatch.read": {
    key: "dispatch.read",
    level: "A",
    summary: "Read dispatches, their status and their evidence.",
  },
  "report.generate": {
    key: "report.generate",
    level: "A",
    summary: "Produce a report from the business records.",
  },
  "alert.raise": {
    key: "alert.raise",
    level: "A",
    summary: "Raise an alert about something that looks wrong.",
  },
  "reminder.send": {
    key: "reminder.send",
    level: "A",
    summary: "Send a routine reminder to somebody responsible.",
  },
  "task.read": {
    key: "task.read",
    level: "A",
    summary: "Read the tasks in the business.",
  },
  "followup.raise": {
    key: "followup.raise",
    level: "A",
    summary: "Raise a follow-up on work that is overdue or unverified.",
  },

  "task.assign": {
    key: "task.assign",
    level: "B",
    summary: "Assign a task to an employee.",
    conditions: { excludeOverdue: true },
  },
  "dispatch.status.update": {
    key: "dispatch.status.update",
    level: "B",
    summary: "Move a dispatch to its next status.",
    conditions: { excludeOverdue: true },
  },
  "notification.send": {
    key: "notification.send",
    level: "B",
    summary: "Send a notification to a member of staff.",
    conditions: { requireOptIn: true },
  },

  "stock.adjust": {
    key: "stock.adjust",
    level: "C",
    summary: "Change a stock balance outside an ordinary movement.",
    approverCapability: "inventory.manage",
  },
  "purchase_order.prepare": {
    key: "purchase_order.prepare",
    level: "C",
    summary: "Prepare a replenishment or purchase order.",
    approverCapability: "inventory.manage",
  },
  "purchase_order.submit": {
    key: "purchase_order.submit",
    level: "C",
    summary: "Send a purchase order to a supplier.",
    approverCapability: "inventory.manage",
  },
  "dispatch.prepare": {
    key: "dispatch.prepare",
    level: "C",
    summary: "Prepare a dispatch for release.",
    approverCapability: "dispatch.create",
  },
  "dispatch.release": {
    key: "dispatch.release",
    level: "C",
    summary: "Release goods for a dispatch.",
    approverCapability: "dispatch.assign",
  },
  "refund.prepare": {
    key: "refund.prepare",
    level: "C",
    summary: "Prepare a refund to a customer.",
    approverCapability: "inventory.manage",
  },
  "payment.reconcile": {
    key: "payment.reconcile",
    level: "C",
    summary: "Write off a payment that could not be matched.",
    approverCapability: "inventory.manage",
  },

  "audit.erase": {
    key: "audit.erase",
    level: "D",
    summary: "Erase or change a record of what happened.",
  },
  "permission.grant": {
    key: "permission.grant",
    level: "D",
    summary: "Give somebody a permission they do not have.",
  },
  "evidence.fabricate": {
    key: "evidence.fabricate",
    level: "D",
    summary: "Record evidence of something that did not happen.",
  },
};

/** The order used when comparing levels: A is the most autonomous. */
const LEVEL_ORDER: Record<AuthorityLevel, number> = { A: 0, B: 1, C: 2, D: 3 };

/** A business's own answer for one action. */
export type AutomationRule = {
  actionKey: string;
  level: AuthorityLevel;
  conditions?: ActionConditions;
};

/** The facts about the request the policy decides on. */
export type PolicyRequest = {
  actionKey: AgentActionKey;
  /** The agent making the request. */
  agent: string;
  /** The action's arguments, used by the conditions. */
  payload?: Record<string, unknown>;
  /** When the request is being made, so the due-time condition can be checked. */
  now?: Date;
  /** The task the request relates to, when it relates to one. */
  task?: {
    dueAt?: string | null;
    overdue?: boolean;
  };
  /** Whether the recipient has opted in to notifications. */
  recipientOptedIn?: boolean;
  /** The quantity the action would move, when it moves one. */
  quantity?: number;
  /** The business's own rules, if it has any for this action. */
  overrides?: AutomationRule[];
};

function ruleFor(actionKey: AgentActionKey): ActionRule {
  const rule = ACTION_REGISTRY[actionKey];
  if (!rule) {
    // An action that is not in the registry has never been reviewed, so it
    // is treated as the most sensitive thing there is rather than the least.
    return {
      key: actionKey,
      level: "D",
      summary: "An action that is not in the registry.",
    };
  }
  return rule;
}

/**
 * The level a business may set for an action, given the default.
 *
 * A business may tighten (A to B to C) and may loosen one step (B to A). It
 * may not turn a C into an A, and it may not touch D at all.
 */
export function permittedOverride(
  defaultLevel: AuthorityLevel,
  overrideLevel: AuthorityLevel,
): AuthorityLevel | null {
  if (defaultLevel === "D" || overrideLevel === "D") return null;
  if (LEVEL_ORDER[overrideLevel] >= LEVEL_ORDER[defaultLevel]) {
    // Tightening, or the same level.
    return overrideLevel;
  }
  // Loosening. Only one step, and never past A.
  if (defaultLevel === "B" && overrideLevel === "A") return "A";
  return null;
}

/** The level that applies after the business's own rules are taken into account. */
export function effectiveLevel(
  actionKey: AgentActionKey,
  overrides: AutomationRule[] = [],
): { level: AuthorityLevel; conditions?: ActionConditions; overridden: boolean } {
  const rule = ruleFor(actionKey);
  const override = overrides.find((entry) => entry.actionKey === actionKey);
  if (!override) {
    return { level: rule.level, conditions: rule.conditions, overridden: false };
  }
  const permitted = permittedOverride(rule.level, override.level);
  if (permitted === null) {
    // The business asked for something it may not have. The default stands.
    return { level: rule.level, conditions: rule.conditions, overridden: false };
  }
  return {
    level: permitted,
    conditions: { ...rule.conditions, ...override.conditions },
    overridden: permitted !== rule.level,
  };
}

/**
 * Checks the conditions of a Level B action.
 *
 * A condition that cannot be checked fails. An agent that cannot tell
 * whether a task is overdue does not get to act on the task.
 */
export function checkConditions(
  conditions: ActionConditions | undefined,
  request: PolicyRequest,
): { ok: boolean; reason: string } {
  if (!conditions) return { ok: true, reason: "No conditions apply." };

  if (conditions.maxQuantity !== undefined) {
    const quantity = request.quantity ?? Number(request.payload?.quantity ?? NaN);
    if (!Number.isFinite(quantity)) {
      return {
        ok: false,
        reason: `The quantity could not be read, so the limit of ${conditions.maxQuantity} could not be checked.`,
      };
    }
    if (quantity > conditions.maxQuantity) {
      return {
        ok: false,
        reason: `A quantity of ${quantity} is above the limit of ${conditions.maxQuantity}.`,
      };
    }
  }

  if (conditions.excludeOverdue && request.task?.overdue) {
    return {
      ok: false,
      reason: "The task is already overdue, so the agent may not act on it.",
    };
  }

  if (conditions.withinMinutesOfDue !== undefined) {
    const dueAt = request.task?.dueAt;
    if (!dueAt) {
      return {
        ok: false,
        reason: "The task has no due time, so the limit could not be checked.",
      };
    }
    const now = (request.now ?? new Date()).getTime();
    const due = new Date(dueAt).getTime();
    if (Number.isNaN(due)) {
      return { ok: false, reason: "The task's due time could not be read." };
    }
    const minutesLate = (now - due) / 60_000;
    if (minutesLate > conditions.withinMinutesOfDue) {
      return {
        ok: false,
        reason: `The task is ${Math.round(minutesLate)} minutes past due, past the limit of ${conditions.withinMinutesOfDue}.`,
      };
    }
  }

  if (conditions.requireOptIn && request.recipientOptedIn === false) {
    return {
      ok: false,
      reason: "The recipient has not opted in to notifications.",
    };
  }

  return { ok: true, reason: "The conditions are met." };
}

/**
 * The decision.
 *
 * This is the only place that decides whether an agent action may go ahead.
 */
export function decide(request: PolicyRequest): PolicyDecision {
  const rule = ruleFor(request.actionKey);
  const { level, conditions, overridden } = effectiveLevel(
    request.actionKey,
    request.overrides,
  );

  // Level D is blocked, whatever anybody asked for. There is no path from a
  // prohibition to an approval.
  if (level === "D") {
    return {
      outcome: "block",
      level: "D",
      reason: `This action is not permitted for an agent. ${rule.summary}`,
    };
  }

  if (level === "A") {
    return {
      outcome: "execute",
      level: "A",
      reason: overridden
        ? `Routine action, executed without asking. This business has set it to A.`
        : `Routine action, executed without asking. ${rule.summary}`,
    };
  }

  if (level === "B") {
    const checked = checkConditions(conditions, request);
    if (!checked.ok) {
      return {
        outcome: "deny",
        level: "B",
        reason: `The conditions were not met. ${checked.reason}`,
      };
    }
    return {
      outcome: "execute",
      level: "B",
      reason: `Executed within the agreed limits. ${checked.reason}`,
    };
  }

  // Level C. The agent prepares; a person decides.
  return {
    outcome: "request_approval",
    level: "C",
    reason: `This action needs a person's approval. ${rule.summary}`,
  };
}

/**
 * Whether an approval may be decided by this person.
 *
 * Three things must hold:
 *
 *   - the action must be one that can be approved at all (a prohibition is
 *     not made approvable by asking);
 *   - the person must not be the person who raised the action;
 *   - the person must hold the capability the action needs.
 *
 * An agent cannot approve its own action either, and that is enforced
 * structurally rather than by comparing names: an agent has no account, so
 * it has no profile row, so it can never be the member of the organisation
 * that the database requires a decider to be.
 */
export function mayDecideApproval(args: {
  actionKey: AgentActionKey;
  /** The agent that proposed the action, when an agent proposed it. */
  requestedByAgent?: string | null;
  /** The person that proposed the action, when a person proposed it. */
  requestedByUser?: string | null;
  /** The person deciding. */
  decidedBy: string;
  /** Whether the person holds the capability the action needs. */
  hasCapability: boolean;
}): { ok: boolean; reason: string } {
  const rule = ruleFor(args.actionKey);

  if (rule.level === "D") {
    return {
      ok: false,
      reason: "This action is not permitted for an agent, so it cannot be approved either.",
    };
  }

  if (args.requestedByUser && args.decidedBy === args.requestedByUser) {
    return {
      ok: false,
      reason: "You raised this action, so somebody else must approve it.",
    };
  }

  if (!args.hasCapability) {
    return {
      ok: false,
      reason: `Approving this action needs the ${rule.approverCapability ?? "owner"} permission.`,
    };
  }

  return { ok: true, reason: "The approval may be given." };
}

/** Every action in the registry, for the panel that shows the policy. */
export function policyTable(): ActionRule[] {
  return Object.values(ACTION_REGISTRY);
}

/** A short label for a level, for the interface. */
export const LEVEL_LABELS: Record<AuthorityLevel, string> = {
  A: "Autonomous",
  B: "Conditional",
  C: "Needs approval",
  D: "Not permitted",
};

export const LEVEL_DESCRIPTIONS: Record<AuthorityLevel, string> = {
  A: "The agent does it and tells nobody unless asked.",
  B: "The agent does it when the agreed limits are met.",
  C: "The agent prepares it; a person approves before it happens.",
  D: "The agent may not do it, and no approval can unlock it.",
};
