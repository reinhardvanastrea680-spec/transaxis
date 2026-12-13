import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ORG_DELETE_ORDER,
  ORG_SCOPED_TABLES,
  PROFILE_REFERENCES,
  clearProfileReferences,
  deleteOrganisationData,
} from "../src/lib/platform-admin-delete.ts";

let passed = 0;
const failures: string[] = [];

function test(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      passed += 1;
    })
    .catch((error) => {
      failures.push(`${name}: ${(error as Error).message}`);
    });
}

/**
 * A stand-in for the Supabase client, which records what it was asked to do.
 *
 * The real client is not used here because the point of these tests is the
 * ORDER and the COLUMN NAMES — the two things that were wrong. A fake that
 * records the calls proves both.
 *
 * The Supabase client's query builder is a promise, so the fake returns
 * something thenable that resolves to `{ data }` or `{ error }`.
 */
function fakeService(options: {
  dispatchIds?: string[];
  failOn?: string[];
} = {}) {
  type Call = {
    op: string;
    table: string;
    column?: string;
    value?: string;
    values?: string[];
  };
  const calls: Call[] = [];

  /** A thenable that resolves to the given result. */
  function resolves(result: unknown) {
    return {
      then(onfulfilled: (value: unknown) => unknown) {
        return Promise.resolve(onfulfilled(result));
      },
    };
  }

  function record(op: string, table: string, extra: Partial<Call> = {}) {
    calls.push({ op, table, ...extra });
  }

  const service = {
    from(table: string) {
      return {
        select: () => ({
          eq: (column: string, value: string) => {
            record("select", table, { column, value });
            return resolves({
              data: (options.dispatchIds ?? []).map((id) => ({ id })),
              error: null,
            });
          },
        }),
        delete: () => ({
          eq: (column: string, value: string) => {
            record("delete", table, { column, value });
            return resolves({
              error: options.failOn?.includes(table)
                ? { message: `cannot delete ${table}` }
                : null,
            });
          },
          in: (column: string, values: string[]) => {
            record("delete", table, { column, values });
            return resolves({
              error: options.failOn?.includes(table)
                ? { message: `cannot delete ${table}` }
                : null,
            });
          },
        }),
        update: () => ({
          eq: (column: string, value: string) => {
            record("update", table, { column, value });
            return resolves({
              error: options.failOn?.includes(table)
                ? { message: `cannot update ${table}` }
                : null,
            });
          },
        }),
      };
    },
  };

  return { service: service as unknown as SupabaseClient, calls };
}

await test("the organisation row is deleted by its key, not by org_id", async () => {
  const { service, calls } = fakeService();
  await deleteOrganisationData(service, "org-1");

  const orgCall = calls.find(
    (c) => c.op === "delete" && c.table === "organizations",
  );
  assert.ok(orgCall, "the organisations table was never deleted");
  assert.equal(orgCall.column, "id");
  assert.equal(orgCall.value, "org-1");
  assert.notEqual(
    orgCall.column,
    "org_id",
    "organizations has no org_id column — using it silently fails",
  );
});

await test("line items are deleted through their dispatch, because they have no org_id", async () => {
  const { service, calls } = fakeService({ dispatchIds: ["d1", "d2"] });
  await deleteOrganisationData(service, "org-1");

  const itemCall = calls.find(
    (c) => c.op === "delete" && c.table === "dispatch_items",
  );
  assert.ok(itemCall, "dispatch_items were never deleted");
  assert.equal(itemCall.column, "dispatch_id");
  assert.deepEqual(itemCall.values, ["d1", "d2"]);
});

await test("line items are deleted before the products they hold", async () => {
  const { service, calls } = fakeService({ dispatchIds: ["d1"] });
  await deleteOrganisationData(service, "org-1");

  const itemsAt = calls.findIndex(
    (c) => c.op === "delete" && c.table === "dispatch_items",
  );
  const productsAt = calls.findIndex(
    (c) => c.op === "delete" && c.table === "products",
  );
  assert.ok(itemsAt >= 0 && productsAt >= 0);
  assert.ok(
    itemsAt < productsAt,
    "dispatch_items holds its product with on delete restrict, so it must go first",
  );
});

await test("the organisation is deleted last, so it cascades what is left", async () => {
  const { service, calls } = fakeService({ dispatchIds: ["d1"] });
  await deleteOrganisationData(service, "org-1");

  const orgAt = calls.findIndex(
    (c) => c.op === "delete" && c.table === "organizations",
  );
  const lastOther = calls
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.op === "delete" && c.table !== "organizations")
    .map(({ i }) => i)
    .reduce((a, b) => Math.max(a, b), -1);

  assert.ok(orgAt > lastOther, "the organisation must be deleted last");
});

await test("every organisation-scoped table is emptied", async () => {
  const { service } = fakeService({ dispatchIds: ["d1"] });
  const outcome = await deleteOrganisationData(service, "org-1");

  for (const table of ORG_SCOPED_TABLES) {
    assert.ok(
      outcome.cleared.includes(table),
      `${table} was not cleared`,
    );
  }
  assert.ok(outcome.cleared.includes("organizations"));
});

await test("no view is in the delete list", async () => {
  // `product_stock` is a view over products and stock_movements. Postgres
  // refuses to write to a view, so asking to delete it fails and the whole
  // organisation delete reports a failure even though the rows went.
  const views = ["product_stock"];
  for (const table of [...ORG_SCOPED_TABLES, ...ORG_DELETE_ORDER]) {
    assert.ok(
      !views.includes(table),
      `${table} is a view and cannot be deleted`,
    );
  }
});

await test("a failure is reported rather than swallowed", async () => {
  const { service } = fakeService({
    dispatchIds: ["d1"],
    failOn: ["products"],
  });
  const outcome = await deleteOrganisationData(service, "org-1");

  assert.equal(outcome.ok, false);
  assert.ok(
    outcome.errors.some((e) => e.includes("products")),
    "the failure was not reported",
  );
  assert.ok(!outcome.cleared.includes("products"));
});

await test("the tables that point at a profile are all cleared", async () => {
  const { service, calls } = fakeService();
  const outcome = await clearProfileReferences(service, "user-1");
  assert.equal(outcome.cleared.length, PROFILE_REFERENCES.length);

  for (const { table, column } of PROFILE_REFERENCES) {
    assert.ok(
      calls.some(
        (c) =>
          c.op === "update" && c.table === table && c.column === column,
      ),
      `${table}.${column} was not cleared`,
    );
  }
  assert.equal(outcome.errors.length, 0);
});

await test("the references cleared are exactly the ones that block a profile delete", async () => {
  // Every one of these is a foreign key to profiles(id) with no on-delete
  // clause, so Postgres refuses to delete the profile while it is set.
  const blocking = new Set([
    "dispatches.assigned_to",
    "dispatches.created_by",
    "audit_logs.actor_id",
    "stock_movements.performed_by",
    "dispatch_pods.uploaded_by",
  ]);
  for (const { table, column } of PROFILE_REFERENCES) {
    assert.ok(
      blocking.has(`${table}.${column}`),
      `${table}.${column} does not block a delete — it need not be cleared`,
    );
  }
});

await test("the delete order holds the tables that must go before the organisation", async () => {
  const itemsAt = ORG_DELETE_ORDER.indexOf("dispatch_items");
  const productsAt = ORG_DELETE_ORDER.indexOf("products");
  assert.ok(itemsAt >= 0 && productsAt >= 0);
  assert.ok(itemsAt < productsAt);
});

if (failures.length) {
  console.error(`\nFAIL ${failures.length} platform admin delete test(s)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`PASS ${passed} platform admin delete tests`);
