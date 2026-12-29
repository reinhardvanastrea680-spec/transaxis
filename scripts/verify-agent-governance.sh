#!/usr/bin/env bash
# Verifies the agent governance migration against a real Postgres.
#
# A plain Postgres container with a stub for Supabase's auth and storage
# schemas. The point is to prove that `supabase/agent_governance.sql` really
# applies, that it applies twice without complaint, and that its triggers
# refuse what they are supposed to refuse.
#
# A plain Postgres is enough because the migration only needs `auth.uid()`,
# `auth.users` and `storage.buckets` to exist — the stub in
# `scripts/agent-governance-prelude.sql` provides them.
#
#   npm run verify:agent-governance
#
# Requires Docker. The container is removed when the run finishes.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(dirname "$HERE")"
NAME="txpg-agent-governance"
PORT="${TXPG_PORT:-5433}"
PASSWORD="local-verify-only"

echo "=== starting the container ==="
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" \
  -e POSTGRES_PASSWORD="$PASSWORD" \
  -e POSTGRES_DB=postgres \
  -p "${PORT}:5432" \
  postgres:16 >/dev/null

echo "=== waiting for it ==="
for i in $(seq 1 60); do
  if docker exec "$NAME" pg_isready -U postgres >/dev/null 2>&1; then
    echo "  ready after ${i}s"
    break
  fi
  sleep 1
done

run_sql() {
  docker exec -i "$NAME" psql -v ON_ERROR_STOP=1 -U postgres -d postgres -q < "$1"
}

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo
echo "=== the auth and storage stub ==="
run_sql "$HERE/agent-governance-prelude.sql"
echo "  ok"

echo
echo "=== the application's schema, in order ==="
for f in schema.sql 002_join_codes.sql 003_rbac.sql 004_fix_profile_escalation.sql \
         005_harden_dispatch_items.sql 006_fix_self_escalation.sql 007_allow_staff_role.sql \
         008_verify_staff_role.sql 009_plans_and_pods.sql 010_driver_read_scope.sql \
         011_delivery_confirmation.sql 012_product_location.sql 013_standard_pro_max_plans.sql; do
  printf '  %-38s' "$f"
  if run_sql "$REPO/supabase/$f" >/dev/null 2>&1; then
    echo "ok"
  else
    echo "FAILED"
    run_sql "$REPO/supabase/$f" 2>&1 | head -12 || true
    echo "--- stopping; the schema did not apply ---"
    exit 1
  fi
done

echo
echo "=== the governance migration ==="
printf '  %-38s' "agent_governance.sql"
if run_sql "$REPO/supabase/agent_governance.sql" >/dev/null 2>&1; then
  echo "ok"
else
  echo "FAILED"
  run_sql "$REPO/supabase/agent_governance.sql" 2>&1 | head -30 || true
  exit 1
fi

echo
echo "=== and it applies a second time (it must be idempotent) ==="
printf '  %-38s' "agent_governance.sql, again"
if run_sql "$REPO/supabase/agent_governance.sql" >/dev/null 2>&1; then
  echo "ok"
else
  echo "FAILED"
  run_sql "$REPO/supabase/agent_governance.sql" 2>&1 | head -30 || true
  exit 1
fi

echo
echo "=== the purchase-order migration ==="
printf '  %-38s' "014_purchase_orders.sql"
if run_sql "$REPO/supabase/014_purchase_orders.sql" >/dev/null 2>&1; then
  echo "ok"
else
  echo "FAILED"
  run_sql "$REPO/supabase/014_purchase_orders.sql" 2>&1 | head -30 || true
  exit 1
fi

run_sql "$HERE/seed-purchase-order-backfill.sql"

echo
echo "=== and it applies a second time (it must be idempotent) ==="
printf '  %-38s' "014_purchase_orders.sql, again"
if run_sql "$REPO/supabase/014_purchase_orders.sql" >/dev/null 2>&1; then
  echo "ok"
else
  echo "FAILED"
  run_sql "$REPO/supabase/014_purchase_orders.sql" 2>&1 | head -30 || true
  exit 1
fi

echo
echo "=== the governance verification ==="
run_sql "$HERE/verify-agent-governance.sql"
echo
echo "=== the purchase-order verification ==="
run_sql "$HERE/verify-purchase-orders.sql"

run_sql "$HERE/seed-stock-adjustment-backfill.sql"

echo
echo "=== the stock-adjustment migration ==="
printf '  %-38s' "015_stock_adjustments.sql"
if run_sql "$REPO/supabase/015_stock_adjustments.sql" >/dev/null 2>&1; then
  echo "ok"
else
  echo "FAILED"
  run_sql "$REPO/supabase/015_stock_adjustments.sql" 2>&1 | head -30 || true
  exit 1
fi

echo
echo "=== and it applies a second time (it must be idempotent) ==="
printf '  %-38s' "015_stock_adjustments.sql, again"
if run_sql "$REPO/supabase/015_stock_adjustments.sql" >/dev/null 2>&1; then
  echo "ok"
else
  echo "FAILED"
  run_sql "$REPO/supabase/015_stock_adjustments.sql" 2>&1 | head -30 || true
  exit 1
fi

echo
echo "=== the stock-adjustment verification ==="
run_sql "$HERE/verify-stock-adjustments.sql"

echo
echo "=== the tables that are now there ==="
docker exec "$NAME" psql -U postgres -d postgres -Atc \
  "select table_name from information_schema.tables where table_schema='public' and table_name in ('agent_runs','agent_actions','approvals','tasks','task_evidence','notifications','automation_rules','purchase_orders','purchase_order_receipts') order by 1;"

echo
echo "=== the container is removed ==="
