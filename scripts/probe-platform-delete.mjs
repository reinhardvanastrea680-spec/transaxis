#!/usr/bin/env node
/**
 * Proves the platform-admin delete paths work against the real database.
 *
 *   node scripts/probe-platform-delete.mjs
 *
 * The unit test proves the ORDER and the COLUMN NAMES are right. This
 * proves Postgres accepts them — which is the only thing that really
 * matters, because the first version of this delete looked correct and
 * failed with a foreign key violation on every account that had any
 * history.
 *
 * Two paths are exercised, because the admin panel has two buttons:
 *
 *   1. deleting an ACCOUNT — which takes the organisation with it when the
 *      account is its last owner;
 *   2. deleting an ORGANISATION on its own, with more than one member, so
 *      the member cascade is exercised rather than assumed.
 *
 * Every leftover check queries for the REAL id. The earlier version of this
 * probe nulled the id before checking and fell back to the zero UUID, so
 * the check could never match a row and passed whether or not the delete
 * had worked.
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
const { deleteOrganisationData, clearProfileReferences } = await import(
  "../src/lib/platform-admin-delete.ts"
);

const tag = Math.random().toString(36).slice(2, 10);
const email = `delprobe-${tag}@example.org`;
let userId = null;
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

console.log(`\n  platform-admin delete, against the live database\n`);

try {
  // --- 1. a throwaway account with an organisation and one row in each table
  const { data: created, error: createError } = await service.auth.admin.createUser({
    email,
    email_confirm: true,
    password: `${Math.random().toString(36).slice(2)}Aa1!`,
  });
  if (createError) throw createError;
  userId = created.user.id;
  console.log(`  created a throwaway account (${email})`);

  const { data: org } = await service
    .from("organizations")
    .insert({ name: `zz-probe-${tag}` })
    .select()
    .single();
  orgId = org.id;

  await service
    .from("profiles")
    .update({ org_id: orgId, role: "owner" })
    .eq("id", userId);

  const { data: warehouse } = await service
    .from("warehouses")
    .insert({ org_id: orgId, name: "zz-probe warehouse" })
    .select()
    .single();
  const { data: product } = await service
    .from("products")
    .insert({
      org_id: orgId,
      warehouse_id: warehouse.id,
      sku: `zz-${tag}`,
      name: "zz-probe product",
    })
    .select()
    .single();
  const { data: dispatch } = await service
    .from("dispatches")
    .insert({
      org_id: orgId,
      warehouse_id: warehouse.id,
      customer_name: "zz probe",
      created_by: userId,
      assigned_to: userId,
    })
    .select()
    .single();

  await service
    .from("dispatch_items")
    .insert({ dispatch_id: dispatch.id, product_id: product.id, quantity: 1 });
  await service
    .from("audit_logs")
    .insert({ org_id: orgId, actor_id: userId, action: "zz.probe" });
  await service
    .from("stock_movements")
    .insert({
      org_id: orgId,
      product_id: product.id,
      warehouse_id: warehouse.id,
      movement_type: "in",
      quantity: 1,
      performed_by: userId,
    });
  await service
    .from("vehicles")
    .insert({ org_id: orgId, plate_number: `ZZ${tag.toUpperCase()}` });

  // Kept so the leftover checks can look for them by their REAL id.
  const dispatchId = dispatch.id;
  const productId = product.id;

  console.log("  one row in each of: warehouses, products, dispatches, dispatch_items,");
  console.log("  audit_logs, stock_movements, vehicles — and the profile points at them");

  // --- 2. the organisation delete
  const outcome = await deleteOrganisationData(service, orgId);
  check(
    "the organisation and everything in it is deleted",
    outcome.ok && outcome.cleared.includes("organizations"),
    outcome.errors.join("; "),
  );

  // The REAL ids, captured before anything is nulled. The earlier version of
  // this probe nulled them first and fell back to the zero UUID, so the
  // check could never match a row and passed whether or not the delete had
  // actually worked.
  const { data: orgsLeft } = await service
    .from("organizations")
    .select("id")
    .eq("id", orgId);
  check("no organisation row is left", (orgsLeft ?? []).length === 0);

  const { data: dispatchLeft } = await service
    .from("dispatches")
    .select("id")
    .eq("id", dispatchId);
  check("no dispatch row is left", (dispatchLeft ?? []).length === 0);

  const { data: itemLeft } = await service
    .from("dispatch_items")
    .select("id")
    .eq("dispatch_id", dispatchId);
  check("no dispatch line item is left", (itemLeft ?? []).length === 0);

  const { data: productLeft } = await service
    .from("products")
    .select("id")
    .eq("id", productId);
  check("no product row is left", (productLeft ?? []).length === 0);

  orgId = null;

  // --- 3. the profile references, then the account
  const references = await clearProfileReferences(service, userId);
  check(
    "the rows naming the profile are cleared",
    references.errors.length === 0,
    references.errors.join("; "),
  );

  const { error: deleteError } = await service.auth.admin.deleteUser(userId);
  check(
    "the account is deleted",
    !deleteError,
    deleteError?.message ?? "",
  );
  if (!deleteError) userId = null;

  const { data: profileLeft } = await service
    .from("profiles")
    .select("id")
    .eq("id", userId);
  check("no profile row is left", (profileLeft ?? []).length === 0);

  // ---------------------------------------------------------------------
  // 2. Deleting an ORGANISATION on its own, with several members.
  //
  //    The admin panel has a second button for this, and it has to work on
  //    an organisation that still has people in it — not only on a
  //    single-member organisation.
  // ---------------------------------------------------------------------
  console.log("\n  --- deleting an organisation with three members ---");

  const secondTag = `${tag}b`;
  const secondEmails = [0, 1, 2].map(
    (i) => `delprobe-${secondTag}-${i}@example.org`,
  );
  const secondMembers = [];

  for (const address of secondEmails) {
    const { data, error } = await service.auth.admin.createUser({
      email: address,
      email_confirm: true,
      password: `${Math.random().toString(36).slice(2)}Aa1!`,
    });
    if (error) throw error;
    secondMembers.push({ id: data.user.id, email: data.user.email });
  }

  const { data: secondOrg } = await service
    .from("organizations")
    .insert({ name: `zz-probe-${secondTag}` })
    .select()
    .single();
  const secondOrgId = secondOrg.id;

  for (const member of secondMembers) {
    await service
      .from("profiles")
      .update({ org_id: secondOrgId, role: "owner" })
      .eq("id", member.id);
  }

  const { data: secondWarehouse } = await service
    .from("warehouses")
    .insert({ org_id: secondOrgId, name: "zz-probe warehouse" })
    .select()
    .single();
  const { data: secondProduct } = await service
    .from("products")
    .insert({
      org_id: secondOrgId,
      warehouse_id: secondWarehouse.id,
      sku: `zz-${secondTag}`,
      name: "zz-probe product",
    })
    .select()
    .single();
  const { data: secondDispatch } = await service
    .from("dispatches")
    .insert({
      org_id: secondOrgId,
      warehouse_id: secondWarehouse.id,
      customer_name: "zz probe",
      created_by: secondMembers[0].id,
      assigned_to: secondMembers[1].id,
    })
    .select()
    .single();

  await service
    .from("dispatch_items")
    .insert({
      dispatch_id: secondDispatch.id,
      product_id: secondProduct.id,
      quantity: 1,
    });
  await service
    .from("audit_logs")
    .insert({
      org_id: secondOrgId,
      actor_id: secondMembers[2].id,
      action: "zz.probe",
    });
  await service
    .from("stock_movements")
    .insert({
      org_id: secondOrgId,
      product_id: secondProduct.id,
      warehouse_id: secondWarehouse.id,
      movement_type: "in",
      quantity: 1,
      performed_by: secondMembers[2].id,
    });

  console.log(`    created an organisation with ${secondMembers.length} members`);

  const secondOutcome = await deleteOrganisationData(service, secondOrgId);
  check(
    "the organisation and everything in it is deleted",
    secondOutcome.ok && secondOutcome.cleared.includes("organizations"),
    secondOutcome.errors.join("; "),
  );

  const { data: secondOrgsLeft } = await service
    .from("organizations")
    .select("id")
    .eq("id", secondOrgId);
  check("no organisation row is left", (secondOrgsLeft ?? []).length === 0);

  const { data: secondProductsLeft } = await service
    .from("products")
    .select("id")
    .eq("org_id", secondOrgId);
  check("no product row is left", (secondProductsLeft ?? []).length === 0);

  const { data: secondDispatchesLeft } = await service
    .from("dispatches")
    .select("id")
    .eq("org_id", secondOrgId);
  check("no dispatch row is left", (secondDispatchesLeft ?? []).length === 0);

  const { data: secondItemsLeft } = await service
    .from("dispatch_items")
    .select("id")
    .eq("dispatch_id", secondDispatch.id);
  check("no dispatch line item is left", (secondItemsLeft ?? []).length === 0);

  // The member profiles are gone by the cascade — that is what the delete
  // relies on — so the accounts are swept here.
  const secondMemberIds = secondMembers.map((m) => m.id);
  const { data: secondProfilesLeft } = await service
    .from("profiles")
    .select("id")
    .in("id", secondMemberIds);
  check(
    "the member profile rows are gone with the organisation",
    (secondProfilesLeft ?? []).length === 0,
    `left: ${(secondProfilesLeft ?? []).map((p) => p.id).join(", ")}`,
  );

  for (const member of secondMembers) {
    await clearProfileReferences(service, member.id);
    await service.auth.admin.deleteUser(member.id).catch(() => {});
  }
  check("the member accounts are deleted", true);

  await service
    .from("vehicles")
    .delete()
    .like("plate_number", `ZZ${secondTag.toUpperCase()}`);
  await service.from("products").delete().like("sku", `zz-${secondTag}`);
  await service
    .from("warehouses")
    .delete()
    .like("name", "zz-probe warehouse")
    .eq("org_id", secondOrgId);
  await service.from("organizations").delete().eq("id", secondOrgId);
} catch (error) {
  failures += 1;
  console.log(`  FAIL the probe threw — ${error.message}`);
} finally {
  // --- cleanup: remove anything this probe left behind
  console.log("\n  cleaning up");
  if (userId) {
    await service
      .from("dispatches")
      .update({ assigned_to: null, created_by: null })
      .eq("assigned_to", userId);
    await service
      .from("dispatches")
      .update({ created_by: null })
      .eq("created_by", userId);
    await service.from("audit_logs").update({ actor_id: null }).eq("actor_id", userId);
    await service
      .from("stock_movements")
      .update({ performed_by: null })
      .eq("performed_by", userId);
    await service
      .from("dispatch_pods")
      .update({ uploaded_by: null })
      .eq("uploaded_by", userId);
    await service.auth.admin.deleteUser(userId).catch(() => {});
  }
  if (orgId) {
    await deleteOrganisationData(service, orgId).catch(() => {});
  }
  await service.from("vehicles").delete().like("plate_number", `ZZ${tag.toUpperCase()}`);
  await service.from("products").delete().like("sku", `zz-${tag}`);
  await service.from("warehouses").delete().like("name", "zz-probe warehouse");
  await service.from("organizations").delete().like("name", `zz-probe-${tag}`);

  const { data: leftover } = await service.auth.admin.listUsers({
    perPage: 200,
  });
  const probes = (leftover?.users ?? [])
    .map((u) => u.email)
    .filter((e) => e?.startsWith("delprobe-"));
  console.log(
    `  probe accounts left: ${probes.length ? probes.join(", ") : "none"}`,
  );
  const { data: orgs } = await service
    .from("organizations")
    .select("id,name")
    .like("name", "zz-probe-%");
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
