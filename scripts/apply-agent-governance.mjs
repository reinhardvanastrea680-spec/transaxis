#!/usr/bin/env node
/**
 * Applies an approved SQL file to the live Supabase database.
 *
 *   SUPABASE_ACCESS_TOKEN=sbp_... npm run db:agent-governance
 *   SUPABASE_ACCESS_TOKEN=sbp_... npm run db:purchase-orders
 *   SUPABASE_ACCESS_TOKEN=sbp_... npm run db:stock-adjustments
 *
 * The token is used once and never written to disk. The second migration
 * requires agent_governance.sql to have been applied first. */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..");
const migrationName = process.argv[2] ?? "agent_governance.sql";
const allowedMigrations = new Set([
  "agent_governance.sql",
  "014_purchase_orders.sql",
  "015_stock_adjustments.sql",
]);
if (!allowedMigrations.has(migrationName)) {
  console.error("Choose agent_governance.sql, 014_purchase_orders.sql, or 015_stock_adjustments.sql.");
  process.exit(2);
}
const sqlFile = join(repo, "supabase", migrationName);

const SUPABASE_REF = process.env.SUPABASE_PROJECT_REF ?? "jydwazheyzxnplchkyok";

async function applyWithManagementApi(token, sql) {
  // The Management API runs a query against the database's `query` role.
  const response = await fetch(
    `https://api.supabase.com/v1/projects/${SUPABASE_REF}/database/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: sql }),
    },
  );
  if (!response.ok) {
    throw new Error(`The Management API returned ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

async function applyWithDirectConnection(connectionString, sql) {
  const { Client } = await import("pg");
  const client = new Client({ connectionString, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

async function main() {
  const sql = await readFile(sqlFile, "utf8");
  console.log(`${migrationName} — ${sql.length} bytes`);

  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (token) {
    console.log("Applying through the Supabase Management API…");
    await applyWithManagementApi(token, sql);
    console.log("Applied.");
    return;
  }

  const connectionString = process.env.DATABASE_URL;
  if (connectionString) {
    console.log("Applying through a direct database connection…");
    await applyWithDirectConnection(connectionString, sql);
    console.log("Applied.");
    return;
  }

  console.error(
    [
      "",
      "No way to reach the database was given.",
      "",
      "  SUPABASE_ACCESS_TOKEN=sbp_... npm run db:agent-governance",
      "  SUPABASE_ACCESS_TOKEN=sbp_... npm run db:purchase-orders",
      "  SUPABASE_ACCESS_TOKEN=sbp_... npm run db:stock-adjustments",
      "  DATABASE_URL=postgres://...            npm run db:agent-governance",
      "",
      `Or paste supabase/${migrationName} into the SQL editor at`,
      "  https://supabase.com/dashboard/project/" + SUPABASE_REF + "/sql",
      "",
    ].join("\n"),
  );
  process.exit(2);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
