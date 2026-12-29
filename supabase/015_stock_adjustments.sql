-- =============================================================================
-- Transaxis migration 015: execute approved stock adjustments atomically
--
-- Approval of a stock.adjust request must append exactly one adjustment
-- movement. The ledger entry, approval decision and agent action outcome are
-- committed together; approved legacy requests are applied once below.
-- =============================================================================

alter table public.stock_movements
  add column if not exists agent_action_id uuid
    references public.agent_actions(id) on delete set null;

create unique index if not exists idx_stock_movements_agent_action_id
  on public.stock_movements(agent_action_id)
  where agent_action_id is not null;

create or replace function public.approve_and_apply_stock_adjustment(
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
  v_new_quantity numeric;
  v_old_quantity integer;
  v_delta integer;
  v_movement_id uuid;
  v_reason text;
  v_existing public.stock_movements%rowtype;
begin
  select * into v_approval
  from public.approvals
  where id = p_approval_id and org_id = p_org_id
  for update;
  if not found then
    raise exception 'That approval was not found in this organisation.';
  end if;
  if v_approval.status not in ('pending', 'approved') then
    raise exception 'That stock-adjustment approval is not open for execution.';
  end if;

  select * into v_action
  from public.agent_actions
  where id = v_approval.action_id and org_id = p_org_id
  for update;
  if not found or v_action.action_key <> 'stock.adjust' then
    raise exception 'This approval is not for a stock adjustment.';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = p_decided_by
      and p.org_id = p_org_id
      and p.role in ('owner', 'admin', 'warehouse')
  ) then
    raise exception 'Applying a stock adjustment requires inventory management permission.';
  end if;

  if v_approval.status = 'pending' then
    if v_action.status <> 'awaiting_approval' then
      raise exception 'The stock-adjustment action is not waiting for approval.';
    end if;
    if v_approval.requested_by_user = p_decided_by then
      raise exception 'The person who raised this action may not approve it.';
    end if;
  elsif v_approval.decided_by is distinct from p_decided_by then
    raise exception 'Only the person who approved this stock adjustment may complete it.';
  end if;

  select * into v_existing
  from public.stock_movements
  where agent_action_id = v_action.id;
  if found then
    if v_action.status <> 'executed' then
      raise exception 'A stock movement already exists for this action but its outcome is inconsistent.';
    end if;
    return coalesce(v_action.result, '{}'::jsonb) || jsonb_build_object('already_applied', true);
  end if;
  if v_action.status = 'executed' then
    raise exception 'The stock adjustment is marked executed but has no linked stock movement.';
  end if;
  if v_action.status not in ('awaiting_approval', 'prepared') then
    raise exception 'The stock-adjustment action is not eligible for execution.';
  end if;

  if jsonb_typeof(v_action.payload->'productId') is distinct from 'string' then
    raise exception 'The stock-adjustment request has no valid product id.';
  end if;
  begin
    v_product_id := (v_action.payload->>'productId')::uuid;
  exception when invalid_text_representation then
    raise exception 'The stock-adjustment request has no valid product id.';
  end;

  if jsonb_typeof(v_action.payload->'newQuantity') is distinct from 'number' then
    raise exception 'The target stock quantity must be a non-negative whole number.';
  end if;
  v_new_quantity := (v_action.payload->>'newQuantity')::numeric;
  if v_new_quantity < 0 or v_new_quantity <> trunc(v_new_quantity) or v_new_quantity > 2147483647 then
    raise exception 'The target stock quantity must be a non-negative whole number.';
  end if;

  select * into v_product
  from public.products
  where id = v_product_id and org_id = p_org_id
  for update;
  if not found then
    raise exception 'The product is not in this organisation.';
  end if;

  select quantity_on_hand into v_old_quantity
  from public.product_stock
  where product_id = v_product.id and org_id = p_org_id;
  v_old_quantity := coalesce(v_old_quantity, 0);
  v_delta := v_new_quantity::integer - v_old_quantity;
  v_reason := nullif(btrim(coalesce(v_action.payload->>'reason', '')), '');

  insert into public.stock_movements (
    org_id, product_id, warehouse_id, movement_type, quantity,
    reason, reference, performed_by, agent_action_id
  ) values (
    p_org_id, v_product.id, v_product.warehouse_id, 'adjustment', v_delta,
    coalesce(v_reason, 'Approved stock adjustment'), v_action.id::text,
    p_decided_by, v_action.id
  ) returning id into v_movement_id;

  if v_approval.status = 'pending' then
    update public.approvals
    set status = 'approved',
        decided_by = p_decided_by,
        decided_at = now(),
        decision_note = p_decision_note
    where id = p_approval_id and org_id = p_org_id;
  end if;

  update public.agent_actions
  set status = 'executed',
      result = jsonb_build_object(
        'stock_movement_id', v_movement_id,
        'product_id', v_product.id,
        'previous_quantity', v_old_quantity,
        'new_quantity', v_new_quantity::integer,
        'delta', v_delta
      ),
      executed_by = p_decided_by,
      executed_at = now(),
      reason = format(
        'Approved and applied: %s changed from %s to %s (%s %s).',
        v_product.name, v_old_quantity, v_new_quantity::integer,
        case when v_delta >= 0 then '+' else '' end || v_delta,
        v_product.unit
      )
  where id = v_action.id and org_id = p_org_id;

  insert into public.audit_logs (
    org_id, actor_id, action, entity_type, entity_id, metadata
  ) values (
    p_org_id,
    p_decided_by,
    'stock.adjustment.applied',
    'stock_movement',
    v_movement_id,
    jsonb_build_object(
      'agent_action_id', v_action.id,
      'product_id', v_product.id,
      'previous_quantity', v_old_quantity,
      'new_quantity', v_new_quantity::integer,
      'delta', v_delta,
      'reason', v_reason
    )
  );

  return jsonb_build_object(
    'stock_movement_id', v_movement_id,
    'product_id', v_product.id,
    'product_name', v_product.name,
    'unit', v_product.unit,
    'previous_quantity', v_old_quantity,
    'new_quantity', v_new_quantity::integer,
    'delta', v_delta,
    'already_applied', false
  );
end;
$$;

revoke all on function public.approve_and_apply_stock_adjustment(uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.approve_and_apply_stock_adjustment(uuid, uuid, uuid, text)
  to service_role;

-- A person already approved these prepared adjustments under the previous
-- implementation. Apply each once through the same guarded transactional path.
do $$
declare
  v_approved record;
begin
  for v_approved in
    select ap.id as approval_id, ap.org_id, ap.decided_by
    from public.approvals ap
    join public.agent_actions a
      on a.id = ap.action_id and a.org_id = ap.org_id
    where ap.status = 'approved'
      and ap.decided_by is not null
      and a.action_key = 'stock.adjust'
      and a.status = 'prepared'
  loop
    perform public.approve_and_apply_stock_adjustment(
      v_approved.approval_id,
      v_approved.org_id,
      v_approved.decided_by,
      'Applied the previously approved stock adjustment.'
    );
  end loop;
end;
$$;
