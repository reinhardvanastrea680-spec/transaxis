\set ON_ERROR_STOP on

\echo '--- backfill corrects legacy execution claims without adding stock ---'
do $$
declare
  action_status text;
  order_id uuid;
  balance integer;
  corrections integer;
  audit_metadata jsonb;
begin
  select a.status, po.id into action_status, order_id
  from public.agent_actions a
  join public.purchase_orders po on po.action_id = a.id
  where a.id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  if action_status <> 'prepared' or order_id is null then
    raise exception 'legacy approved action was not corrected into an internal order';
  end if;
  select quantity_on_hand into balance from public.product_stock
  where product_stock.product_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  if balance <> 0 then raise exception 'backfill unexpectedly changed stock to %', balance; end if;
  select count(*) into corrections from public.audit_logs
  where action = 'agent.purchase_order.execution_corrected'
    and entity_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  if corrections <> 1 then raise exception 'expected one correction audit record, found %', corrections; end if;
  select metadata into audit_metadata from public.audit_logs
  where action = 'agent.purchase_order.execution_corrected'
    and entity_id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  if audit_metadata->>'previous_executed_at' is null or audit_metadata->>'previous_status' <> 'executed' then
    raise exception 'the correction audit did not preserve the prior execution claim';
  end if;
  raise notice 'ok  legacy status corrected and audited; on-hand remains 0';
end $$;

\echo '--- purchase orders: governance, approval, and receipt are atomic ---'
do $$
<<test_case>>
declare
  org_id uuid := gen_random_uuid();
  member_id uuid;
  warehouse_id uuid := gen_random_uuid();
  product_id uuid := gen_random_uuid();
  run_id uuid := gen_random_uuid();
  action_id uuid := gen_random_uuid();
  approval_id uuid := gen_random_uuid();
  order_id uuid;
  receipt_id uuid := gen_random_uuid();
  result jsonb;
  balance integer;
  order_status text;
  received integer;
  receipt_count integer;
begin
  insert into public.organizations (id, name, join_code)
  values (org_id, 'PO Verify Org', 'P' || substr(org_id::text, 1, 6));

  insert into auth.users (id, email)
  values (gen_random_uuid(), 'po-' || substr(org_id::text, 1, 8) || '@example.org')
  returning id into member_id;
  update public.profiles p set org_id = test_case.org_id, role = 'owner' where p.id = member_id;

  insert into public.warehouses (id, org_id, name)
  values (warehouse_id, org_id, 'PO Verify Warehouse');
  insert into public.products (id, org_id, warehouse_id, sku, name, reorder_level)
  values (product_id, org_id, warehouse_id, 'PO-TEST', 'PO Test Product', 60);
  insert into public.stock_movements
    (org_id, product_id, warehouse_id, movement_type, quantity, reason, performed_by)
  values (org_id, product_id, warehouse_id, 'in', 12, 'Opening balance', member_id);

  insert into public.agent_runs (id, org_id, agent, trigger, status)
  values (run_id, org_id, 'operations', 'test', 'completed');
  insert into public.agent_actions
    (id, org_id, run_id, action_key, authority_level, status, payload)
  values (
    action_id, org_id, run_id, 'purchase_order.prepare', 'C', 'awaiting_approval',
    jsonb_build_object('productId', product_id::text, 'quantity', 48, 'note', 'Replenishment test')
  );
  insert into public.approvals
    (id, org_id, action_id, status, requested_by_agent, reason)
  values (approval_id, org_id, action_id, 'pending', 'operations', 'Test approval');

  result := public.approve_agent_purchase_order(approval_id, org_id, member_id, 'Approved for test');
  order_id := (result->>'purchase_order_id')::uuid;
  if order_id is null then raise exception 'approval did not create a purchase order'; end if;

  select quantity_on_hand into balance from public.product_stock where product_stock.product_id = test_case.product_id;
  if balance <> 12 then raise exception 'approval changed on-hand stock to % before receipt', balance; end if;
  select status into order_status from public.approvals where id = approval_id;
  if order_status <> 'approved' then raise exception 'approval row has status %', order_status; end if;
  select status into order_status from public.agent_actions where id = action_id;
  if order_status <> 'prepared' then raise exception 'agent action status is %, expected prepared', order_status; end if;
  select status, quantity_received into order_status, received
  from public.purchase_orders where id = order_id;
  if order_status <> 'approved' or received <> 0 then
    raise exception 'new PO state is % / % received, expected approved / 0', order_status, received;
  end if;

  result := public.receive_purchase_order(receipt_id, order_id, org_id, member_id, 20);
  if (result->>'quantity_received')::integer <> 20 then raise exception 'first receipt result is wrong'; end if;
  -- A network retry with the same receipt id must not make a second movement.
  perform public.receive_purchase_order(receipt_id, order_id, org_id, member_id, 20);
  select quantity_on_hand into balance from public.product_stock where public.product_stock.product_id = test_case.product_id;
  if balance <> 32 then raise exception 'retry duplicated receipt; on-hand is % instead of 32', balance; end if;

  begin
    perform public.receive_purchase_order(receipt_id, order_id, org_id, member_id, 21);
    raise exception 'a receipt id was reused with a different quantity';
  exception when others then
    if sqlerrm not like '%already used for a different receipt%' then raise; end if;
  end;

  begin
    perform public.receive_purchase_order(gen_random_uuid(), order_id, org_id, member_id, 29);
    raise exception 'an over-receipt was accepted';
  exception when others then
    if sqlerrm not like '%exceeds the remaining ordered quantity%' then raise; end if;
  end;

  perform public.receive_purchase_order(gen_random_uuid(), order_id, org_id, member_id, 28);
  select quantity_on_hand into balance from public.product_stock where product_stock.product_id = test_case.product_id;
  select status, quantity_received into order_status, received
  from public.purchase_orders where id = order_id;
  select count(*) into receipt_count from public.purchase_order_receipts where purchase_order_id = order_id;
  if balance <> 60 or order_status <> 'received' or received <> 48 or receipt_count <> 2 then
    raise exception 'final receipt state is stock %, PO % / % received / % receipts', balance, order_status, received, receipt_count;
  end if;

  begin
    perform public.receive_purchase_order(gen_random_uuid(), order_id, org_id, member_id, 1);
    raise exception 'a receipt after full delivery was accepted';
  exception when others then
    if sqlerrm not like '%not open for receipt%' then raise; end if;
  end;

  if not has_function_privilege('service_role', 'public.approve_agent_purchase_order(uuid,uuid,uuid,text)', 'EXECUTE') then
    raise exception 'service_role cannot approve a purchase order';
  end if;
  if has_function_privilege('authenticated', 'public.approve_agent_purchase_order(uuid,uuid,uuid,text)', 'EXECUTE') then
    raise exception 'authenticated can bypass the approval server action';
  end if;
  if has_function_privilege('anon', 'public.receive_purchase_order(uuid,uuid,uuid,uuid,integer)', 'EXECUTE') then
    raise exception 'anon can receive stock';
  end if;

  if not (select relrowsecurity from pg_class where oid = 'public.purchase_orders'::regclass) then
    raise exception 'purchase_orders has RLS disabled';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.purchase_order_receipts'::regclass) then
    raise exception 'purchase_order_receipts has RLS disabled';
  end if;
  raise notice 'ok  approval creates an approved order without stock; receipt increments ledger exactly once';
end $$;

\echo 'PASSED — purchase-order approval and receipt workflow'
