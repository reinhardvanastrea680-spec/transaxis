-- =============================================================================
-- Transaxis migration 014: approved purchase orders and atomic stock receipt
--
-- An approval creates an approved purchase-order record; it does not pretend
-- that a supplier was contacted or that goods have arrived. On-hand stock
-- changes only through receive_purchase_order(), which writes a receipt and
-- its stock movement in one transaction.
--
-- Apply after agent_governance.sql. Safe to run more than once.
-- =============================================================================

create table if not exists public.purchase_orders (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations(id) on delete cascade,
  action_id         uuid not null unique references public.agent_actions(id) on delete cascade,
  product_id        uuid not null references public.products(id) on delete restrict,
  warehouse_id      uuid references public.warehouses(id) on delete set null,
  quantity_ordered  integer not null check (quantity_ordered > 0),
  quantity_received integer not null default 0,
  status            text not null default 'approved'
                    check (status in ('approved', 'partially_received', 'received', 'cancelled')),
  note              text,
  approved_by       uuid references public.profiles(id) on delete set null,
  approved_at       timestamptz not null default now(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint purchase_orders_received_range
    check (quantity_received >= 0 and quantity_received <= quantity_ordered),
  constraint purchase_orders_receipt_state
    check (
      (status = 'approved' and quantity_received = 0)
      or (status = 'partially_received' and quantity_received > 0 and quantity_received < quantity_ordered)
      or (status = 'received' and quantity_received = quantity_ordered)
      or status = 'cancelled'
    )
);

create index if not exists idx_purchase_orders_org_status
  on public.purchase_orders(org_id, status, created_at desc);
create index if not exists idx_purchase_orders_product
  on public.purchase_orders(org_id, product_id, created_at desc);

create table if not exists public.purchase_order_receipts (
  id                uuid primary key,
  org_id            uuid not null references public.organizations(id) on delete cascade,
  purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
  stock_movement_id uuid not null unique references public.stock_movements(id) on delete restrict,
  quantity          integer not null check (quantity > 0),
  warehouse_id      uuid references public.warehouses(id) on delete set null,
  received_by       uuid references public.profiles(id) on delete set null,
  received_at       timestamptz not null default now()
);

create index if not exists idx_purchase_order_receipts_order
  on public.purchase_order_receipts(org_id, purchase_order_id, received_at desc);

alter table public.purchase_orders enable row level security;
alter table public.purchase_order_receipts enable row level security;

drop policy if exists "org members can view purchase orders" on public.purchase_orders;
create policy "org members can view purchase orders"
  on public.purchase_orders for select
  using (org_id = public.current_org_id());

drop policy if exists "org members can view purchase order receipts" on public.purchase_order_receipts;
create policy "org members can view purchase order receipts"
  on public.purchase_order_receipts for select
  using (org_id = public.current_org_id());

grant select on public.purchase_orders, public.purchase_order_receipts to authenticated, service_role;

-- Only this server-side, service-role RPC can approve and materialize an agent
-- purchase-order request. It creates the order and decides the approval in the
-- same transaction. A retry after a lost response returns the existing order.
create or replace function public.approve_agent_purchase_order(
  p_approval_id uuid,
  p_org_id uuid,
  p_decided_by uuid,
  p_decision_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_approval public.approvals%rowtype;
  v_action public.agent_actions%rowtype;
  v_product public.products%rowtype;
  v_product_id uuid;
  v_quantity numeric;
  v_order_id uuid;
  v_note text;
begin
  select * into v_approval
  from public.approvals
  where id = p_approval_id and org_id = p_org_id
  for update;
  if not found then
    raise exception 'That approval was not found in this organisation.';
  end if;

  if v_approval.status = 'approved' then
    select id into v_order_id
    from public.purchase_orders
    where action_id = v_approval.action_id and org_id = p_org_id;
    if v_order_id is not null then
      return jsonb_build_object('purchase_order_id', v_order_id, 'already_approved', true);
    end if;
    raise exception 'The approval is already decided but has no purchase-order record.';
  end if;
  if v_approval.status <> 'pending' then
    raise exception 'That approval has already been decided.';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = p_decided_by
      and p.org_id = p_org_id
      and p.role in ('owner', 'admin', 'warehouse')
  ) then
    raise exception 'Approving a purchase order requires inventory management permission.';
  end if;
  if v_approval.requested_by_user = p_decided_by then
    raise exception 'The person who raised this action may not approve it.';
  end if;

  select * into v_action
  from public.agent_actions
  where id = v_approval.action_id and org_id = p_org_id
  for update;
  if not found or v_action.action_key <> 'purchase_order.prepare' then
    raise exception 'This approval is not for a purchase-order preparation action.';
  end if;
  if v_action.status <> 'awaiting_approval' then
    raise exception 'The purchase-order action is not waiting for approval.';
  end if;

  if jsonb_typeof(v_action.payload->'productId') is distinct from 'string' then
    raise exception 'The purchase-order request has no valid product id.';
  end if;
  begin
    v_product_id := (v_action.payload->>'productId')::uuid;
  exception when invalid_text_representation then
    raise exception 'The purchase-order request has no valid product id.';
  end;

  if jsonb_typeof(v_action.payload->'quantity') is distinct from 'number' then
    raise exception 'The purchase-order quantity must be a positive whole number.';
  end if;
  v_quantity := (v_action.payload->>'quantity')::numeric;
  if v_quantity <= 0 or v_quantity <> trunc(v_quantity) or v_quantity > 2147483647 then
    raise exception 'The purchase-order quantity must be a positive whole number.';
  end if;

  select * into v_product
  from public.products
  where id = v_product_id and org_id = p_org_id;
  if not found then
    raise exception 'The product is not in this organisation.';
  end if;

  v_note := nullif(btrim(coalesce(v_action.payload->>'note', v_action.payload->>'reason', '')), '');
  insert into public.purchase_orders (
    org_id, action_id, product_id, warehouse_id, quantity_ordered,
    note, approved_by, approved_at
  ) values (
    p_org_id, v_action.id, v_product.id, v_product.warehouse_id, v_quantity::integer,
    v_note, p_decided_by, now()
  ) returning id into v_order_id;

  update public.approvals
  set status = 'approved',
      decided_by = p_decided_by,
      decided_at = now(),
      decision_note = p_decision_note
  where id = p_approval_id and org_id = p_org_id;

  update public.agent_actions
  set status = 'prepared',
      result = jsonb_build_object('purchase_order_id', v_order_id),
      reason = 'Approved purchase order recorded. It has not been sent to a supplier; stock changes only when delivery is received.'
  where id = v_action.id and org_id = p_org_id;

  return jsonb_build_object('purchase_order_id', v_order_id, 'already_approved', false);
end;
$$;

-- A receipt is the only part of this flow that changes on-hand stock. The
-- order row is locked, the receipt is idempotent by its caller-supplied UUID,
-- and stock movement + receipt + order totals commit or roll back together.
create or replace function public.receive_purchase_order(
  p_receipt_id uuid,
  p_purchase_order_id uuid,
  p_org_id uuid,
  p_received_by uuid,
  p_quantity integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.purchase_orders%rowtype;
  v_existing public.purchase_order_receipts%rowtype;
  v_movement_id uuid;
  v_total_received integer;
  v_new_status text;
begin
  if p_receipt_id is null or p_quantity is null or p_quantity <= 0 then
    raise exception 'Receipt quantity must be a positive whole number.';
  end if;

  select * into v_order
  from public.purchase_orders
  where id = p_purchase_order_id and org_id = p_org_id
  for update;
  if not found then
    raise exception 'The approved purchase order was not found in this organisation.';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = p_received_by
      and p.org_id = p_org_id
      and p.role in ('owner', 'admin', 'warehouse')
  ) then
    raise exception 'Recording a receipt requires inventory management permission.';
  end if;

  select * into v_existing
  from public.purchase_order_receipts
  where id = p_receipt_id;
  if found then
    if v_existing.org_id <> p_org_id
      or v_existing.purchase_order_id <> p_purchase_order_id
      or v_existing.quantity <> p_quantity
      or v_existing.received_by is distinct from p_received_by then
      raise exception 'This receipt id was already used for a different receipt.';
    end if;
    return jsonb_build_object(
      'receipt_id', v_existing.id,
      'purchase_order_id', v_existing.purchase_order_id,
      'quantity', v_existing.quantity,
      'quantity_received', v_order.quantity_received,
      'duplicate', true
    );
  end if;

  if v_order.status not in ('approved', 'partially_received') then
    raise exception 'This purchase order is not open for receipt.';
  end if;
  if p_quantity > v_order.quantity_ordered - v_order.quantity_received then
    raise exception 'Receipt quantity exceeds the remaining ordered quantity.';
  end if;

  insert into public.stock_movements (
    org_id, product_id, warehouse_id, movement_type, quantity,
    reason, reference, performed_by
  ) values (
    p_org_id, v_order.product_id, v_order.warehouse_id, 'in', p_quantity,
    'Received against approved purchase order', v_order.id::text, p_received_by
  ) returning id into v_movement_id;

  insert into public.purchase_order_receipts (
    id, org_id, purchase_order_id, stock_movement_id, quantity,
    warehouse_id, received_by
  ) values (
    p_receipt_id, p_org_id, v_order.id, v_movement_id, p_quantity,
    v_order.warehouse_id, p_received_by
  );

  v_total_received := v_order.quantity_received + p_quantity;
  v_new_status := case
    when v_total_received = v_order.quantity_ordered then 'received'
    else 'partially_received'
  end;
  update public.purchase_orders
  set quantity_received = v_total_received,
      status = v_new_status,
      updated_at = now()
  where id = v_order.id and org_id = p_org_id;

  return jsonb_build_object(
    'receipt_id', p_receipt_id,
    'purchase_order_id', v_order.id,
    'quantity', p_quantity,
    'quantity_received', v_total_received,
    'status', v_new_status,
    'duplicate', false
  );
end;
$$;

revoke all on function public.approve_agent_purchase_order(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.approve_agent_purchase_order(uuid, uuid, uuid, text) to service_role;
revoke all on function public.receive_purchase_order(uuid, uuid, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.receive_purchase_order(uuid, uuid, uuid, uuid, integer) to service_role;

-- Preserve already-approved agent requests as approved orders, but do not add
-- stock: these actions were never receipts. Invalid or cross-tenant payloads
-- are deliberately omitted for manual review rather than guessed.
insert into public.purchase_orders (
  org_id, action_id, product_id, warehouse_id, quantity_ordered, note,
  status, approved_by, approved_at, created_at, updated_at
)
select
  a.org_id,
  a.id,
  p.id,
  p.warehouse_id,
  (a.payload->>'quantity')::integer,
  nullif(btrim(coalesce(a.payload->>'note', a.payload->>'reason', '')), ''),
  'approved',
  ap.decided_by,
  coalesce(ap.decided_at, a.proposed_at),
  coalesce(ap.decided_at, a.proposed_at),
  coalesce(ap.decided_at, a.proposed_at)
from public.agent_actions a
join public.approvals ap on ap.action_id = a.id and ap.org_id = a.org_id
join public.products p on p.id::text = a.payload->>'productId' and p.org_id = a.org_id
where a.action_key = 'purchase_order.prepare'
  and ap.status = 'approved'
  and jsonb_typeof(a.payload->'quantity') = 'number'
  and (a.payload->>'quantity') ~ '^[1-9][0-9]*$'
  and (a.payload->>'quantity')::numeric <= 2147483647
on conflict (action_id) do nothing;

-- Earlier approval handling marked these requests "executed" despite having
-- no supplier or stock effect. Correct that claim and append an audit entry.
with previously_executed as (
  select a.id as action_id, a.org_id, po.id as purchase_order_id,
         a.executed_by as previous_actor, a.executed_at as previous_time
  from public.agent_actions a
  join public.purchase_orders po on po.action_id = a.id
  where a.action_key = 'purchase_order.prepare'
    and a.status = 'executed'
  for update of a
),
corrected as (
  update public.agent_actions a
  set status = 'prepared',
      result = coalesce(a.result, '{}'::jsonb) || jsonb_build_object('purchase_order_id', old.purchase_order_id),
      reason = 'Corrected: approval recorded an internal purchase order only; it was not sent to a supplier and no stock was received.',
      executed_by = null,
      executed_at = null
  from previously_executed old
  where old.action_id = a.id
  returning a.org_id, a.id as action_id, old.purchase_order_id,
            old.previous_actor, old.previous_time
)
insert into public.audit_logs (org_id, actor_id, action, entity_type, entity_id, metadata)
select
  org_id,
  previous_actor,
  'agent.purchase_order.execution_corrected',
  'agent_action',
  action_id,
  jsonb_build_object(
    'previous_status', 'executed',
    'corrected_status', 'prepared',
    'purchase_order_id', purchase_order_id,
    'previous_executed_at', previous_time,
    'reason', 'Approval did not send an order or receive stock.'
  )
from corrected;

comment on table public.purchase_orders is
  'Approved internal replenishment orders. On-hand stock changes only through recorded receipts.';
comment on table public.purchase_order_receipts is
  'Physical deliveries received against an approved purchase order; each receipt links to one stock movement.';
