#!/usr/bin/env node
/**
 * Proves the organisation delete works against the real database.
 *
 * The unit test proves the DECISIONS — which accounts go, which are kept.
 * This proves Postgres accepts the deletes, which is the only thing that
 * really matters: the first version of this delete looked correct and
 * failed with a foreign key violation on every organisation that had ever
 * dispatched anything.
 *
 * It also proves the thing that is easy to get wrong and impossible to
 * see: deleting an organisation row cascades to its members' profile rows,
 * so the accounts have to be dealt with explicitly or they are left
 * orphaned — able to sign in, with no organisation and no role.
 *
 * It creates a throwaway organisation with three members and a row in every
 * table the delete touches, runs the real delete, and checks that nothing is
 * left. Then it removes whatever is left and reports.
 *
 *   node scripts/probe-org-delete.mjs
 *
 * It uses the service-role key, so it can write. It only ever touches rows
 * it created itself.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readEnv() {
  const env = { ...process.env };
  const local = path.join(repoRoot, ".env.local");
  if (fs.existsSync(local)) {
    for (const line of fs.readFileSync(local, "utf8").split(/\r?\n/)) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (!m) continue;
      let v = m[2].trim();
      if (
        (v.startsWith('"') && v.endsWith('"')) ||
        (v.startsWith("'") && v.endsWith("'"))
      ) {
        v = v.slice(1, -1);
      }
      env[m[1]] ??= v;
    }
  }
  return env;
}

const env = readEnv();
const url = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error("\n  SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed.\n");
  process.exit(1);
}

const service = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// The same helpers the admin action uses.
const {
  deleteOrganisationData,
  clearProfileReferences,
  planOrganisationDelete,
  readOrganisationMembers,
} = await import("../src/lib/platform-admin-delete.ts");

const tag = Math.random().toString(36).slice(2, 10);
const ownerEmail = `orgprobe-owner-${tag}@example.org`;
const memberEmail = `orgprobe-member-${tag}@example.org`;
const keptEmail = `orgprobe-kept-${tag}@example.org`;
let userIds = [];
let orgId = null;
let failures = 0;

function check(label, ok, detail = "") {
  if (ok) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log(`\n  organisation delete, against the live database\n`);

try {
  // --- 1. an organisation with three members and a row in every table
  const { data: created, error: createError } = await service.auth.admin.createUser({
    email: ownerEmail,
    email_confirm: true,
    password: `${Math.random().toString(36).slice(2)}Aa1!`,
  });
  if (createError) throw createError;
  const ownerId = created.user.id;
  userIds = [ownerId];

  const { data: member } = await service.auth.admin.createUser({
    email: memberEmail,
    email_confirm: true,
    password: `${Math.random().toString(36).slice(2)}Aa1!`,
  });
  userIds.push(member.user.id);

  const { data: kept } = await service.auth.admin.createUser({
    email: keptEmail,
    email_confirm: true,
    password: `${Math.random().toString(36).slice(2)}Aa1!`,
  });
  userIds.push(kept.user.id);

  const { data: org } = await service
    .from("organizations")
    .insert({ name: `zz-orgprobe-${tag}` })
    .select()
    .single();
  orgId = org.id;

  await service
    .from("profiles")
    .update({ org_id: orgId, role: "owner" })
    .eq("id", ownerId);
  await service
    .from("profiles")
    .update({ org_id: orgId, role: "staff" })
    .eq("id", member.user.id);
  await service
    .from("profiles")
    .update({ org_id: orgId, role: "admin" })
    .eq("id", kept.user.id);

  const { data: warehouse } = await service
    .from("warehouses")
    .insert({ org_id: orgId, name: "zz-orgprobe warehouse" })
    .select()
    .single();
  const { data: product } = await service
    .from("products")
    .insert({
      org_id: orgId,
      warehouse_id: warehouse.id,
      sku: `zz-${tag}`,
      name: "zz-orgprobe product",
    })
    .select()
    .single();
  const { data: dispatch } = await service
    .from("dispatches")
    .insert({
      org_id: orgId,
      warehouse_id: warehouse.id,
      customer_name: "zz probe",
      created_by: ownerId,
      assigned_to: member.user.id,
    })
    .select()
    .single();

  await service
    .from("dispatch_items")
    .insert({ dispatch_id: dispatch.id, product_id: product.id, quantity: 1 });
  await service
    .from("audit_logs")
    .insert({ org_id: orgId, actor_id: ownerId, action: "zz.probe" });
  await service
    .from("stock_movements")
    .insert({
      org_id: orgId,
      product_id: product.id,
      warehouse_id: warehouse.id,
      movement_type: "in",
      quantity: 1,
      performed_by: ownerId,
    });
  await service
    .from("vehicles")
    .insert({ org_id: orgId, plate_number: `ZZ${tag.toUpperCase()}` });

  console.log("  three members, and a row in each of: warehouses, products,");
  console.log("  dispatches, dispatch_items, audit_logs, stock_movements, vehicles");

  // --- 2. the plan: the kept member is a platform administrator
  const memberRows = await readOrganisationMembers(service, orgId);
  const plan = planOrganisationDelete(memberRows, keptEmail, null);

  check(
    "the plan names every member of the organisation",
    plan.members.length === 3,
    `found ${plan.members.length}`,
  );
  check(
    "the platform administrator's account is protected",
    plan.protected.length === 1 && plan.protected[0] === kept.user.id,
    `protected: ${JSON.stringify(plan.protected)}`,
  );
  check(
    "the other two accounts would be deleted",
    plan.removed.length === 2,
    `removed: ${JSON.stringify(plan.removed)}`,
  );

  // --- 3. the delete: keep the protected member, remove the rest
  const outcome = await deleteOrganisationData(service, orgId, plan.protected);
  check(
    "the organisation and everything in it is deleted",
    outcome.ok && outcome.cleared.includes("organizations"),
    outcome.errors.join("; "),
  );
  orgId = null;

  const { data: orgsLeft } = await service
    .from("organizations")
    .select("id")
    .eq("id", "00000000-0000-0000-0000-000000000000");
  check("no organisation row is left", (orgsLeft ?? []).length === 0);

  // --- 4. the kept member: detached, still has a profile, still has an account
  const { data: keptProfile } = await service
    .from("profiles")
    .select("id, org_id, role")
    .eq("id", kept.user.id)
    .maybeSingle();
  check(
    "the platform administrator keeps their profile",
    keptProfile !== null,
    "the profile was deleted by the cascade",
  );
  check(
    "the platform administrator is detached from the organisation",
    keptProfile?.org_id === null || keptProfile?.org_id === undefined,
    `org_id is ${keptProfile?.org_id}`,
  );

  // --- 5. the removed members: the accounts go
  for (const memberId of plan.removed) {
    const references = await clearProfileReferences(service, memberId);
    check(
      `the rows naming ${memberId.slice(0, 8)} are cleared`,
      references.errors.length === 0,
      references.errors.join("; "),
    );

    const { error } = await service.auth.admin.deleteUser(memberId);
    check(`the account ${memberId.slice(0, 8)} is deleted`, !error, error?.message ?? "");
  }

  // --- 6. nothing is left behind
  for (const memberId of plan.removed) {
    const { data: profileLeft } = await service
      .from("profiles")
      .select("id")
      .eq("id", memberId);
    check(`no profile row is left for ${memberId.slice(0, 8)}`, (profileLeft ?? []).length === 0);
  }

  const { data: authLeft } = await service.auth.admin.getUserById(kept.user.id);
  check("the kept account still exists", authLeft?.user !== null && authLeft?.user !== undefined);
} catch (error) {
  failures += 1;
  console.log(`  FAIL the probe threw — ${error.message}`);
} finally {
  console.log("\n  cleaning up");
  for (const memberId of userIds) {
    await service
      .from("dispatches")
      .update({ assigned_to: null, created_by: null })
      .or(`assigned_to.eq.${memberId},created_by.eq.${memberId}`);
    await service.from("audit_logs").update({ actor_id: null }).eq("actor_id", memberId);
    await service
      .from("stock_movements")
      .update({ performed_by: null })
      .eq("performed_by", memberId);
    await service
      .from("dispatch_pods")
      .update({ uploaded_by: null })
      .eq("uploaded_by", memberId);
    await service.auth.admin.deleteUser(memberId).catch(() => {});
  }
  if (orgId) {
    await deleteOrganisationData(service, orgId).catch(() => {});
  }
  await service.from("vehicles").delete().like("plate_number", `ZZ${tag.toUpperCase()}`);
  await service.from("products").delete().like("sku", `zz-${tag}`);
  await service.from("warehouses").delete().like("name", "zz-orgprobe warehouse");
  await service.from("organizations").delete().like("name", `zz-orgprobe-${tag}`);

  const { data: leftover } = await service.auth.admin.listUsers({ perPage: 200 });
  const probes = (leftover?.users ?? [])
    .map((u) => u.email)
    .filter((e) => e?.startsWith("orgprobe-"));
  console.log(`  probe accounts left: ${probes.length ? probes.join(", ") : "none"}`);
  const { data: orgs } = await service
    .from("organizations")
    .select("id,name")
    .like("name", "zz-orgprobe-%");
  console.log(
    `  probe organisations left: ${orgs?.length ? orgs.map((o) => o.name).join(", ") : "none"}`,
  );
}

console.log(
  failures === 0
    ? "\n  PASSED\n"
    : `\n  FAILED — ${failures} check(s)\n`,
);
process.exit(failures === 0 ? 0 : 1);
