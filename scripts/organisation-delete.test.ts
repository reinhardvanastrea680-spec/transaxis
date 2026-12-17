import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ORG_DELETE_ORDER,
  ORG_SCOPED_TABLES,
  PROFILE_REFERENCES,
  planOrganisationDelete,
} from "../src/lib/platform-admin-delete.ts";

/**
 * The rules that decide what deleting an organisation does.
 *
 * The delete itself is proven against the live database by
 * `npm run probe:delete`. These tests cover the decisions — which
 * accounts go, which are kept, and what the order of the deletes is —
 * because those are the parts a unit test can pin down exactly.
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

// --- the plan ---

test("every member who is not a platform administrator has their account deleted", () => {
  const plan = planOrganisationDelete(
    [
      { id: "u1", email: "owner@example.com", full_name: "Owner", role: "owner" },
      { id: "u2", email: "staff@example.com", full_name: "Staff", role: "staff" },
      { id: "u3", email: "driver@example.com", full_name: "Driver", role: "driver" },
    ],
    "founder@example.com",
    null,
  );

  assert.deepEqual(plan.removed, ["u1", "u2", "u3"]);
  assert.deepEqual(plan.protected, []);
});

test("a platform administrator's account is kept, never deleted", () => {
  // Deleting the organisation an administrator belongs to would delete the
  // organisation, and with it their profile. The allowlist is a list of
  // addresses, so there would be no way back into the panel to undo it.
  const plan = planOrganisationDelete(
    [
      { id: "u1", email: "founder@example.com", full_name: "Founder", role: "owner" },
      { id: "u2", email: "staff@example.com", full_name: "Staff", role: "staff" },
    ],
    "FOUNDER@example.com , partner@example.com",
    null,
  );

  assert.deepEqual(plan.removed, ["u2"]);
  assert.deepEqual(plan.protected, ["u1"]);
  assert.equal(plan.members.find((m) => m.id === "u1")?.isPlatformAdmin, true);
});

test("an administrator listed by user id is protected too", () => {
  const plan = planOrganisationDelete(
    [
      { id: "abc-123", email: "anyone@example.com", role: "owner" },
      { id: "def-456", email: "other@example.com", role: "staff" },
    ],
    null,
    "ABC-123",
  );

  assert.deepEqual(plan.removed, ["def-456"]);
  assert.deepEqual(plan.protected, ["abc-123"]);
});

test("an empty allowlist protects nobody", () => {
  // An empty allowlist denies everyone access to the panel, so it cannot
  // be protecting anybody either. Every member is removed.
  const plan = planOrganisationDelete(
    [{ id: "u1", email: "owner@example.com", role: "owner" }],
    null,
    null,
  );

  assert.deepEqual(plan.removed, ["u1"]);
  assert.deepEqual(plan.protected, []);
});

test("the email comparison ignores case and surrounding space", () => {
  const plan = planOrganisationDelete(
    [{ id: "u1", email: "Founder@Example.com", role: "owner" }],
    "  founder@example.com  ",
    null,
  );

  assert.deepEqual(plan.protected, ["u1"]);
});

test("a member with no email is removed, not protected", () => {
  // The allowlist is matched on the address. An account with no address
  // cannot be on it, so it is not protected.
  const plan = planOrganisationDelete(
    [{ id: "u1", email: null, role: "owner" }],
    "founder@example.com",
    null,
  );

  assert.deepEqual(plan.removed, ["u1"]);
});

test("an organisation with no members has an empty plan", () => {
  const plan = planOrganisationDelete([], "founder@example.com", null);

  assert.deepEqual(plan.members, []);
  assert.deepEqual(plan.removed, []);
  assert.deepEqual(plan.protected, []);
});

// --- the order of the deletes ---

test("the line items go before the products they hold", () => {
  // `dispatch_items.product_id` is `on delete restrict`, so a product
  // cannot be deleted while a line item still points at it. This is the
  // failure that made the first version of the delete fail on every
  // organisation that had ever dispatched anything.
  const itemsAt = ORG_DELETE_ORDER.indexOf("dispatch_items");
  const productsAt = ORG_DELETE_ORDER.indexOf("products");
  assert.ok(itemsAt >= 0, "dispatch_items is not in the delete order");
  assert.ok(productsAt >= 0, "products is not in the delete order");
  assert.ok(
    itemsAt < productsAt,
    "the line items must go before the products",
  );
});

test("the organisation row is deleted on its own, after the tables", () => {
  // Every organisation-scoped table cascades from the organisation row, so
  // it is deleted last and separately.
  assert.ok(
    !ORG_DELETE_ORDER.includes("organizations"),
    "the organisation row must not be in the table order",
  );
});

test("the view is not in the delete list", () => {
  // `product_stock` is a VIEW. Postgres refuses to write to a view:
  // "cannot delete from view product_stock".
  assert.ok(
    !ORG_SCOPED_TABLES.includes("product_stock"),
    "the view must not be in the delete list",
  );
  assert.ok(
    !ORG_DELETE_ORDER.includes("product_stock"),
    "the view must not be in the delete order",
  );
});

test("the dispatch items are reached through their dispatch", () => {
  // `dispatch_items` has no `org_id` column — it reaches the organisation
  // through its dispatch. Deleting it by `org_id` fails with "column
  // dispatch_items.org_id does not exist".
  assert.ok(
    !ORG_SCOPED_TABLES.includes("dispatch_items"),
    "dispatch_items does not hold an org_id",
  );
});

test("every table that holds organisation rows is emptied", () => {
  for (const table of ORG_SCOPED_TABLES) {
    assert.ok(
      ORG_DELETE_ORDER.includes(table),
      `${table} holds organisation rows but is not in the delete order`,
    );
  }
});

// --- the profile references ---

test("the references that block a profile delete are all cleared", () => {
  // These are the foreign keys declared without an `on delete` clause.
  // Postgres refuses the profile delete while any of them still names it.
  const columns = PROFILE_REFERENCES.map((r) => `${r.table}.${r.column}`);
  for (const expected of [
    "dispatches.assigned_to",
    "dispatches.created_by",
    "audit_logs.actor_id",
    "stock_movements.performed_by",
    "dispatch_pods.uploaded_by",
  ]) {
    assert.ok(
      columns.includes(expected),
      `${expected} blocks a profile delete and is not cleared`,
    );
  }
});

test("a column with on delete set null is not cleared by hand", () => {
  // `dispatches.confirmed_by` is `on delete set null`. The database clears
  // it itself, and listing it would be a false claim that it blocks
  // anything.
  const columns = PROFILE_REFERENCES.map((r) => `${r.table}.${r.column}`);
  assert.ok(
    !columns.includes("dispatches.confirmed_by"),
    "confirmed_by does not block the delete",
  );
});

// --- the admin panel exposes it ---

test("the admin panel has a delete control for an organisation", () => {
  // The server action alone is not the feature. Without a button, the
  // organisation cannot be deleted by an administrator at all.
  const client = readFileSync(
    new URL("../src/app/platform-admin/platform-admin-client.tsx", import.meta.url),
    "utf8",
  );

  assert.match(client, /deletePlatformOrganisation/);
  assert.match(client, /previewOrganisationDelete/);
  // The button itself, on the organisation row.
  assert.match(client, /openOrganisationDelete\(\{ id: org\.id, name: org\.name \}\)/);
  assert.match(client, /aria-label=\{`Delete \$\{org\.name\}`\}/);
});

test("the server action authorises before it uses the service key", () => {
  // A server action is a public HTTP endpoint. Without the check, anyone
  // who found the action id could delete any organisation using the
  // service-role key.
  const actions = readFileSync(
    new URL("../src/app/platform-admin/actions.ts", import.meta.url),
    "utf8",
  );

  const body = actions.slice(
    actions.indexOf("export async function deletePlatformOrganisation"),
  );
  const authAt = body.indexOf("requirePlatformAdmin()");
  const checkAt = body.indexOf("auth.ok");
  // The service client is only reached AFTER the authorisation has been
  // checked — `auth.service` is what carries it.
  const serviceAt = body.indexOf("auth.service");

  assert.ok(authAt >= 0, "the action does not authenticate the caller");
  assert.ok(checkAt >= 0, "the action does not check the allowlist");
  assert.ok(serviceAt >= 0, "the action never uses the service client");
  assert.ok(
    authAt < serviceAt && checkAt < serviceAt,
    "the service-role client is used before the caller is authorised",
  );
  // And the raw factory must not be called directly in the action.
  assert.ok(
    !/getServiceClient\(\)/.test(body),
    "the action builds its own service client instead of using the checked one",
  );
});

test("the organisation delete reports what it could not remove", () => {
  // A delete that partly failed must say so. Silently reporting success
  // is how the first version of this delete hid a surviving organisation.
  const actions = readFileSync(
    new URL("../src/app/platform-admin/actions.ts", import.meta.url),
    "utf8",
  );
  assert.match(actions, /warnings: string\[\]/);
  assert.match(actions, /warnings\.push\(\.\.\.outcome\.errors\)/);
});

if (failures.length) {
  console.error(`\nFAIL ${failures.length} organisation delete test(s)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`PASS ${passed} organisation delete tests`);
