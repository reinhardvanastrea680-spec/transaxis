#!/usr/bin/env node
/**
 * Applies supabase/agent_governance.sql to the live database.
 *
 * The governance tables are new, so they have to be created before the
 * Operations Centre has anything to show. There are three ways to run this,
 * and they all apply exactly the same file:
 *
 *   1. With a Supabase personal access token (the recommended way):
 *
 *        SUPABASE_ACCESS_TOKEN=sbp_... npm run db:agent-governance
 *
 *      The token is used once, for this command, and is never written to
 *      disk. It is not read from `.env.local` and it is not committed.
 *
 *   2. With a direct database password:
 *
 *        DATABASE_URL=postgres://... npm run db:agent-governance
 *
 *   3. By hand: open the SQL editor at
 *        https://supabase.com/dashboard/project/jydwazheyzxnplchkyok/sql
 *      paste the file, and press Run.
 *
 * The file is idempotent. Running it twice creates nothing twice.
 */

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..");
const sqlFile = join(repo, "supabase", "agent_governance.sql");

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
  console.log(`agent_governance.sql — ${sql.length} bytes`);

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
      "  DATABASE_URL=postgres://...            npm run db:agent-governance",
      "",
      "Or paste supabase/agent_governance.sql into the SQL editor at",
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
