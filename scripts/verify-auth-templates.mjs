#!/usr/bin/env node
/**
 * Confirms what Supabase actually stored for the mailer templates.
 *
 * The GoTrue settings endpoint does not expose template bodies, so this reads
 * them from the Management API — the same source the configure script writes
 * to. It checks that the templates which must carry the one-time code do
 * carry it, and that every template still carries its link.
 *
 * The access token is read from the environment and never printed.
 */

const API = "https://api.supabase.com/v1";

import fs from "node:fs";

/** Reads the local env file, so the script works without exported variables. */
function loadEnv(file = ".env.local") {
  if (!fs.existsSync(file)) return {};
  const out = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (
      (v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))
    ) {
      v = v.slice(1, -1);
    }
    out[m[1]] = v;
  }
  return out;
}

const env = { ...loadEnv(), ...process.env };

const token = env.SUPABASE_ACCESS_TOKEN;
if (!token) {
  console.error("\n  SUPABASE_ACCESS_TOKEN is not set.\n");
  process.exit(1);
}

const supabaseUrl = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const ref =
  process.argv[2] ?? supabaseUrl.match(/https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1];

if (!ref) {
  console.error("\n  Could not work out the project ref.\n");
  process.exit(1);
}

const res = await fetch(`${API}/projects/${ref}/config/auth`, {
  headers: {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  },
});

if (!res.ok) {
  console.error(`\n  GET config/auth -> ${res.status}\n`);
  process.exit(1);
}

const cfg = await res.json();

const TEMPLATES = [
  { name: "recovery", field: "mailer_templates_recovery_content", needsCode: false },
  { name: "confirmation", field: "mailer_templates_confirmation_content", needsCode: true },
  { name: "magic link", field: "mailer_templates_magic_link_content", needsCode: true },
  { name: "email change", field: "mailer_templates_email_change_content", needsCode: false },
  { name: "invite", field: "mailer_templates_invite_content", needsCode: false },
];

let failures = 0;

console.log("\n  mailer templates as stored\n");

for (const t of TEMPLATES) {
  const body = String(cfg[t.field] ?? "");
  const hasToken = body.includes("{{ .Token }}");
  const hasUrl = body.includes("{{ .ConfirmationURL }}");
  // Supabase's own default body opens with its stock heading. Ours does not.
  const isDefault = /<h2>\s*Confirm your email/i.test(body);
  const ours = body.trim().length > 0 && !isDefault;

  const problems = [];
  if (!ours) problems.push("still the Supabase default");
  if (t.needsCode && !hasToken) problems.push("does not carry the code");
  if (!hasUrl) problems.push("lost its link");

  if (problems.length) failures += 1;

  console.log(
    `  ${problems.length ? "FAIL" : "ok  "} ${t.name.padEnd(14)} ${String(body.length).padStart(5)} chars  ` +
      `code=${hasToken ? "yes" : "no "}  link=${hasUrl ? "yes" : "no "}` +
      (problems.length ? `  — ${problems.join(", ")}` : ""),
  );
}

// The subjects are set too, so the email reads like ours.
console.log("");
for (const [label, field] of [
  ["confirmation", "mailer_subjects_confirmation"],
  ["magic link", "mailer_subjects_magic_link"],
]) {
  const subject = String(cfg[field] ?? "");
  console.log(`  subject ${label.padEnd(14)} ${subject || "(empty)"}`);
}

if (failures) {
  console.log(`\n  FAILED — ${failures} template(s)\n`);
  process.exit(1);
}

console.log("\n  PASSED\n");
