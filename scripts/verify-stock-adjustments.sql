\set ON_ERROR_STOP on

\echo '--- stock adjustment: legacy approval backfill ---'
do $$
declare
  action_status text;
  balance integer;
  delta integer;
  movement_count integer;
  audit_count integer;
begin
  select status into action_status
  from public.agent_actions
  where id = '55555555-5555-4555-8555-555555555555';
  select quantity_on_hand into balance
  from public.product_stock
  where product_id = '33333333-3333-4333-8333-333333333333';
  select quantity into delta
  from public.stock_movements
  where agent_action_id = '55555555-5555-4555-8555-555555555555';
  select count(*) into movement_count
  from public.stock_movements
  where agent_action_id = '55555555-5555-4555-8555-555555555555';
  select count(*) into audit_count
  from public.audit_logs
  where action = 'stock.adjustment.applied'
    and metadata->>'agent_action_id' = '55555555-5555-4555-8555-555555555555';

  if action_status <> 'executed' or balance <> 20 or delta <> 8 or movement_count <> 1 or audit_count <> 1 then
    raise exception 'legacy adjustment mismatch: action %, balance %, delta %, movements %, audits %',
      action_status, balance, delta, movement_count, audit_count;
  end if;
  raise notice 'ok  approved legacy action applied once: 12 -> 20';
end $$;

\echo '--- stock adjustment: approval + ledger movement are atomic ---'
do $$
declare
  org_id uuid := '11111111-1111-4111-8111-111111111111';
  member_id uuid := '22222222-2222-4222-8222-222222222222';
  approval_id uuid := '99999999-9999-4999-8999-999999999999';
  action_id uuid := '88888888-8888-4888-8888-888888888888';
  result jsonb;
  balance integer;
  action_status text;
  movement_count integer;
begin
  result := public.approve_and_apply_stock_adjustment(
    approval_id, org_id, member_id, 'Approved test receipt'
  );
  if (result->>'previous_quantity')::integer <> 5
    or (result->>'new_quantity')::integer <> 8
    or (result->>'delta')::integer <> 3 then
    raise exception 'unexpected adjustment result: %', result;
  end if;

  perform public.approve_and_apply_stock_adjustment(
    approval_id, org_id, member_id, 'Retry'
  );
  select quantity_on_hand into balance
  from public.product_stock
  where product_id = '77777777-7777-4777-8777-777777777777';
  select a.status into action_status from public.agent_actions a where a.id = action_id;
  select count(*) into movement_count
  from public.stock_movements
  where agent_action_id = action_id;
  if balance <> 8 or action_status <> 'executed' or movement_count <> 1 then
    raise exception 'retry was not idempotent: balance %, action status %, movements %',
      balance, action_status, movement_count;
  end if;
  if not has_function_privilege('service_role', 'public.approve_and_apply_stock_adjustment(uuid,uuid,uuid,text)', 'EXECUTE') then
    raise exception 'service_role cannot apply approved stock adjustments';
  end if;
  if has_function_privilege('authenticated', 'public.approve_and_apply_stock_adjustment(uuid,uuid,uuid,text)', 'EXECUTE') then
    raise exception 'authenticated can bypass the server approval action';
  end if;
  raise notice 'ok  pending approval applied once: 5 -> 8';
end $$;

\echo 'PASSED — approved stock adjustments update the stock ledger once'
