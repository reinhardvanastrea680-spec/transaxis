#!/usr/bin/env node
/**
 * Checks the live pages, signed in as somebody who can actually reach them.
 *
 *   node scripts/verify-signed-in-pages.mjs [baseUrl]
 *
 * This exists because of a bug that only showed up signed in. The public
 * Supabase URL was deleted from the deployment, so any page that still read
 * it got `undefined` and crashed — but a signed-out request redirects before
 * the code runs, so an unauthenticated check sees every route as fine. The
 * staff page was returning a 500 for anybody with the right role, and every
 * signed-out check said the site was healthy.
 *
 * So the check signs in as a real user with an owner role and fetches the
 * pages that read the credentials directly.
 *
 * The token, the session and the cookie value are never printed.
 */

import fs from "node:fs";

const env = {};
for (const line of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (!m) continue;
  let v = m[2].trim();
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    v = v.slice(1, -1);
  }
  env[m[1]] = v;
}

const { createClient } = await import("@supabase/supabase-js");
const { createServerClient } = await import("@supabase/ssr");

const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// The roles that can reach the staff roster.
const OWNER_ROLES = ["owner", "admin", "warehouse"];

const { data: profiles } = await admin
  .from("profiles")
  .select("id, role, org_id")
  .in("role", OWNER_ROLES)
  .not("org_id", "is", null);

console.log("\n  profiles that can reach the staff roster:", profiles?.length ?? 0);

if (!profiles?.length) {
  console.log("  none — nobody has an owner role with an organisation\n");
  process.exit(1);
}

const { data: list } = await admin.auth.admin.listUsers({
  page: 1,
  perPage: 200,
});

const byId = new Map((list?.users ?? []).map((u) => [u.id, u]));

for (const p of profiles) {
  const u = byId.get(p.id);
  if (!u?.email) continue;

  const { data: link } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: u.email,
  });
  if (!link?.properties?.hashed_token) continue;

  const cookies = new Map();
  const server = createServerClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
      setAll: (items) => {
        for (const { name, value } of items) cookies.set(name, value);
      },
    },
  });

  const { error } = await server.auth.verifyOtp({
    type: "email",
    token_hash: link.properties.hashed_token,
  });
  if (error) continue;

  const cookie = [...cookies].map(([n, v]) => `${n}=${v}`).join("; ");
  const target = process.argv[2] ?? "https://transaxis.com.ng";

  console.log(
    `\n  checking as ${u.email.replace(/^(.).*(@.*)$/, "$1...$2")} (${p.role})`,
  );

  const ROUTES = [
    "/staff",
    "/dashboard",
    "/dispatch",
    "/inventory",
    "/stocktaking",
    "/reports",
    "/billing",
    "/cookies",
  ];

  let failures = 0;
  for (const route of ROUTES) {
    const res = await fetch(`${target}${route}`, {
      headers: { cookie, "user-agent": "Mozilla/5.0" },
      redirect: "manual",
    });
    const html = await res.text();
    const crashed =
      /This page couldn't load|couldn't load|A server error occurred/i.test(html);
    const serverError = res.status >= 500;
    const ok = !crashed && !serverError;
    if (!ok) failures += 1;
    console.log(
      `    ${ok ? "ok  " : "FAIL"} ${route.padEnd(16)} ${res.status}` +
        (crashed ? "  — the error page" : "") +
        (res.status === 307 ? `  -> ${res.headers.get("location")}` : ""),
    );
  }

  console.log(failures ? "\n  FAILED\n" : "\n  PASSED\n");
  process.exit(failures ? 1 : 0);
}
