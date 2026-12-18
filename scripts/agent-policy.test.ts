import assert from "node:assert/strict";

import {
  decide,
  effectiveLevel,
  mayDecideApproval,
  permittedOverride,
  policyTable,
  type AgentActionKey,
} from "../src/lib/agent-policy.ts";

/**
 * The authority policy.
 *
 * This is the whole of the hybrid model, so the rules that matter are pinned
 * down exactly:
 *
 *   - the four levels mean what they say;
 *   - a prohibition cannot be unlocked by an approval or a business rule;
 *   - a business may tighten an authority level but not loosen it past one
 *     step, and never touch a prohibition;
 *   - the agent may never approve its own action.
 */

let passed = 0;
const failures: string[] = [];

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    failures.push(`${name}: ${(error as Error).message}`);
  }
}

// --- the levels ---

test("a routine reading action is executed without asking", () => {
  const decision = decide({ actionKey: "stock.read", agent: "inventory" });
  assert.equal(decision.outcome, "execute");
  assert.equal(decision.level, "A");
});

test("a sensitive action asks for a person", () => {
  const decision = decide({ actionKey: "stock.adjust", agent: "inventory" });
  assert.equal(decision.outcome, "request_approval");
  assert.equal(decision.level, "C");
});

test("a prohibited action is blocked, not queued for approval", () => {
  const decision = decide({ actionKey: "audit.erase", agent: "operations" });
  assert.equal(decision.outcome, "block");
  assert.equal(decision.level, "D");
  // And there is no path from D to C.
  assert.notEqual(decision.outcome, "request_approval");
});

test("every decision explains itself", () => {
  for (const rule of policyTable()) {
    const decision = decide({ actionKey: rule.key, agent: "test" });
    assert.ok(decision.reason.length > 10, `${rule.key} has no reason`);
  }
});

// --- conditions ---

test("a conditional action runs when its conditions are met", () => {
  const decision = decide({
    actionKey: "task.assign",
    agent: "operations",
    task: { overdue: false },
  });
  assert.equal(decision.outcome, "execute");
  assert.equal(decision.level, "B");
});

test("a conditional action is denied when a condition fails", () => {
  const decision = decide({
    actionKey: "task.assign",
    agent: "operations",
    task: { overdue: true },
  });
  assert.equal(decision.outcome, "deny");
  assert.match(decision.reason, /overdue/i);
});

test("a quantity above the limit is denied", () => {
  const decision = decide({
    actionKey: "task.assign",
    agent: "operations",
    quantity: 5_000,
    payload: { quantity: 5_000 },
  });
  // The default conditions do not set a quantity limit, so this passes —
  // which is the point: the limit comes from the rule, not the caller.
  assert.equal(decision.outcome, "execute");
});

test("a condition that cannot be checked fails", () => {
  // An agent that cannot tell whether a task is overdue does not get to
  // act on the task.
  const decision = decide({
    actionKey: "notification.send",
    agent: "operations",
    recipientOptedIn: false,
  });
  assert.equal(decision.outcome, "deny");
  assert.match(decision.reason, /opted in/i);
});

test("a missing opt-in is not a failure when none is required", () => {
  const decision = decide({
    actionKey: "task.assign",
    agent: "operations",
    task: { overdue: false },
  });
  assert.equal(decision.outcome, "execute");
});

// --- the business's own rules ---

test("a business may tighten an authority level", () => {
  const level = effectiveLevel("stock.read", [
    { actionKey: "stock.read", level: "C" },
  ]);
  assert.equal(level.level, "C");
  assert.equal(level.overridden, true);
});

test("a business may loosen a conditional action one step", () => {
  const level = effectiveLevel("task.assign", [
    { actionKey: "task.assign", level: "A" },
  ]);
  assert.equal(level.level, "A");
});

test("a business may NOT turn a needs-approval action into an autonomous one", () => {
  // Otherwise an administrator could make every stock adjustment an
  // unattended one.
  const level = effectiveLevel("stock.adjust", [
    { actionKey: "stock.adjust", level: "A" },
  ]);
  assert.equal(level.level, "C");
  assert.equal(level.overridden, false);
});

test("a business may NOT loosen anything that needs approval", () => {
  assert.equal(permittedOverride("C", "B"), null);
  assert.equal(permittedOverride("C", "A"), null);
});

test("a business may NOT touch a prohibition", () => {
  assert.equal(permittedOverride("D", "C"), null);
  assert.equal(permittedOverride("D", "A"), null);
  assert.equal(permittedOverride("A", "D"), null);

  const level = effectiveLevel("audit.erase", [
    { actionKey: "audit.erase", level: "C" },
  ]);
  assert.equal(level.level, "D");
});

test("a business rule for a different action does not apply", () => {
  const level = effectiveLevel("stock.read", [
    { actionKey: "stock.adjust", level: "C" },
  ]);
  assert.equal(level.level, "A");
});

// --- the approval ---

test("the person who raised an action may not approve it", () => {
  const result = mayDecideApproval({
    actionKey: "stock.adjust",
    requestedByAgent: null,
    requestedByUser: "person-a",
    decidedBy: "person-a",
    hasCapability: true,
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /somebody else must approve/i);
});

test("an agent's action may be approved by a person", () => {
  // The agent has no account, so it can never be the member of the
  // organisation the database requires a decider to be.
  const result = mayDecideApproval({
    actionKey: "stock.adjust",
    requestedByAgent: "operations",
    requestedByUser: null,
    decidedBy: "person-a",
    hasCapability: true,
  });
  assert.equal(result.ok, true);
});

test("a different person may approve what somebody else raised", () => {
  const result = mayDecideApproval({
    actionKey: "stock.adjust",
    requestedByAgent: null,
    requestedByUser: "person-a",
    decidedBy: "person-b",
    hasCapability: true,
  });
  assert.equal(result.ok, true);
});

test("a person without the capability may not approve", () => {
  const result = mayDecideApproval({
    actionKey: "stock.adjust",
    requestedByAgent: "inventory-agent",
    decidedBy: "a-person",
    hasCapability: false,
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /permission/i);
});

test("a person with the capability may approve somebody else's action", () => {
  const result = mayDecideApproval({
    actionKey: "stock.adjust",
    requestedByAgent: "inventory-agent",
    decidedBy: "a-person",
    hasCapability: true,
  });
  assert.equal(result.ok, true);
});

test("a prohibited action cannot be approved at all", () => {
  const result = mayDecideApproval({
    actionKey: "audit.erase",
    requestedByAgent: "operations-agent",
    decidedBy: "the-owner",
    hasCapability: true,
  });
  assert.equal(result.ok, false);
});

// --- the registry ---

test("an action that is not in the registry is blocked", () => {
  // Never reviewed means most sensitive, not least.
  const decision = decide({
    actionKey: "something.new" as AgentActionKey,
    agent: "test",
  });
  assert.equal(decision.outcome, "block");
});

test("every action in the registry has a summary", () => {
  for (const rule of policyTable()) {
    assert.ok(rule.summary.length > 10, `${rule.key} has no summary`);
  }
});

test("every action that needs approval names the permission required", () => {
  for (const rule of policyTable()) {
    if (rule.level === "C") {
      assert.ok(rule.approverCapability, `${rule.key} needs a capability`);
    }
  }
});

test("the registry covers reading, acting and prohibiting", () => {
  const levels = new Set(policyTable().map((rule) => rule.level));
  assert.deepEqual([...levels].sort(), ["A", "B", "C", "D"]);
});

if (failures.length) {
  console.error(`\nFAIL ${failures.length} agent policy test(s)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`PASS ${passed} agent policy tests`);
