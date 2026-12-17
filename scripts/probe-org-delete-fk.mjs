#!/usr/bin/env node
/**
 * What does deleting an organisation row actually do to the people in it?
 *
 * This is the question that decides the semantics of an organisation
 * delete. If `profiles.org_id` cascades, deleting the organisation deletes
 * the profile rows — and the `auth.users` rows survive as orphans whose
 * accounts still work but which have no profile, no organisation and no
 * role. That is a worse outcome than either keeping or deliberately
 * removing the accounts.
 *
 * It also answers whether the auth users have to be dealt with explicitly.
 *
 *   node scripts/probe-org-delete-fk.mjs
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

const tag = Math.random().toString(36).slice(2, 10);
const email = `fkprobe-${tag}@example.org`;
let userId = null;
let orgId = null;

console.log(`\n  what does deleting an organisation do to its members?\n`);

try {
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
    .insert({ name: `zz-fkprobe-${tag}` })
    .select()
    .single();
  orgId = org.id;

  await service
    .from("profiles")
    .update({ org_id: orgId, role: "owner" })
    .eq("id", userId);

  const { data: profileBefore } = await service
    .from("profiles")
    .select("id,org_id,role")
    .eq("id", userId)
    .maybeSingle();
  console.log(`  the profile now points at the organisation: ${JSON.stringify(profileBefore)}`);

  // Delete ONLY the organisation row. Nothing else.
  const { error: deleteError } = await service
    .from("organizations")
    .delete()
    .eq("id", orgId);
  console.log(`  deleting the organisation row: ${deleteError ? `FAILED — ${deleteError.message}` : "accepted"}`);
  if (!deleteError) orgId = null;

  const { data: profileAfter } = await service
    .from("profiles")
    .select("id,org_id,role")
    .eq("id", userId)
    .maybeSingle();
  console.log(
    `  the profile afterwards: ${profileAfter ? JSON.stringify(profileAfter) : "GONE — it was deleted by the cascade"}`,
  );

  const { data: authAfter } = await service.auth.admin.getUserById(userId);
  console.log(
    `  the auth account afterwards: ${authAfter?.user ? "still exists" : "gone"}`,
  );

  console.log(
    `\n  => ${
      profileAfter
        ? "the profile SURVIVED. Deleting the organisation leaves the member in place with no organisation."
        : "the profile was DELETED by the cascade. The auth account survives as an orphan."
    }`,
  );
} catch (error) {
  console.log(`  FAIL the probe threw — ${error.message}`);
} finally {
  console.log("\n  cleaning up");
  if (userId) {
    await service.auth.admin.deleteUser(userId).catch(() => {});
  }
  if (orgId) {
    await service.from("organizations").delete().eq("id", orgId).catch(() => {});
  }
  await service.from("organizations").delete().like("name", `zz-fkprobe-${tag}`);
  const { data: leftover } = await service.auth.admin.listUsers({ perPage: 200 });
  const probes = (leftover?.users ?? [])
    .map((u) => u.email)
    .filter((e) => e?.startsWith("fkprobe-"));
  console.log(`  probe accounts left: ${probes.length ? probes.join(", ") : "none"}`);
  const { data: orgs } = await service
    .from("organizations")
    .select("id,name")
    .like("name", "zz-fkprobe-%");
  console.log(
    `  probe organisations left: ${orgs?.length ? orgs.map((o) => o.name).join(", ") : "none"}`,
  );
}

console.log("");
