import assert from "node:assert/strict";
import fs from "node:fs";

const toolsSource = fs.readFileSync(new URL("../src/lib/agent-tools.ts", import.meta.url), "utf8");
const approvalHandler = toolsSource.slice(toolsSource.indexOf("export async function decideApproval"));
const approvalUpdate = approvalHandler.match(/\.from\("agent_actions"\)\s*\.update\(\{([\s\S]*?)\}\)\s*\.eq\("id", approval\.action_id\)/)?.[1];

assert.ok(approvalUpdate, "the approval handler must update its linked agent action");
assert.match(
  approvalUpdate,
  /status:\s*args\.approve\s*\?\s*"prepared"\s*:\s*"rejected"/,
  "an approval must not mark an action executed when no business effect ran",
);
assert.match(
  approvalUpdate,
  /not executed|not been executed|no business change/i,
  "the action record must explain that approval did not execute the business operation",
);

const receiptAction = fs.readFileSync(new URL("../src/app/operations/actions.ts", import.meta.url), "utf8");
assert.match(
  approvalHandler,
  /action\.action_key === "purchase_order\.prepare"[\s\S]*?rpc\("approve_agent_purchase_order"/,
  "approving an agent purchase order must create its transactional order record",
);
assert.match(
  approvalHandler,
  /action\.action_key === "stock\.adjust"[\s\S]*?rpc\("approve_and_apply_stock_adjustment"/,
  "an approved stock adjustment must atomically append its stock movement",
);
assert.match(
  receiptAction,
  /can\(actor\.role, "inventory\.manage"\)[\s\S]*?rpc\("receive_purchase_order"/,
  "only an inventory manager may call the atomic receipt function",
);
assert.match(receiptAction, /p_org_id: actor\.orgId/, "the receipt tenant must come from the signed-in profile");

const runnerSource = fs.readFileSync(new URL("../src/lib/agent-runner.ts", import.meta.url), "utf8");
assert.match(
  runnerSource,
  /above the reorder level[\s\S]*?ask for that target[\s\S]*?ordering exactly up to the threshold/i,
  "the agent must not treat the reorder level as an above-threshold target",
);

console.log("PASS purchase-order approvals create orders; stock approvals apply one authorized ledger adjustment");
