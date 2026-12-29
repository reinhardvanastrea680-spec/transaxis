\set ON_ERROR_STOP on

-- Seed an already-approved stock adjustment to exercise migration 015's
-- one-time execution, plus a pending approval for the live RPC path.
insert into public.organizations (id, name, join_code)
values ('11111111-1111-4111-8111-111111111111', 'Stock Adjust Verify', 'STOCKADJ');

insert into auth.users (id, email)
values ('22222222-2222-4222-8222-222222222222', 'stock-adjust-verify@example.org');
update public.profiles
set org_id = '11111111-1111-4111-8111-111111111111', role = 'owner'
where id = '22222222-2222-4222-8222-222222222222';

insert into public.products (id, org_id, sku, name, unit, reorder_level)
values
  ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', 'ADJ-LEGACY', 'Legacy Adjust Test', 'crate', 20),
  ('77777777-7777-4777-8777-777777777777', '11111111-1111-4111-8111-111111111111', 'ADJ-PENDING', 'Pending Adjust Test', 'crate', 10);

insert into public.stock_movements
  (org_id, product_id, movement_type, quantity, reason, performed_by)
values
  ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333', 'in', 12, 'Opening balance', '22222222-2222-4222-8222-222222222222'),
  ('11111111-1111-4111-8111-111111111111', '77777777-7777-4777-8777-777777777777', 'in', 5, 'Opening balance', '22222222-2222-4222-8222-222222222222');

insert into public.agent_runs (id, org_id, agent, trigger, status)
values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'operations', 'verify', 'completed');

insert into public.agent_actions (
  id, org_id, run_id, action_key, authority_level, status, payload
) values
  (
    '55555555-5555-4555-8555-555555555555',
    '11111111-1111-4111-8111-111111111111',
    '44444444-4444-4444-8444-444444444444',
    'stock.adjust', 'C', 'prepared',
    jsonb_build_object(
      'productId', '33333333-3333-4333-8333-333333333333',
      'newQuantity', 20,
      'reason', 'Legacy approved delivery received'
    )
  ),
  (
    '88888888-8888-4888-8888-888888888888',
    '11111111-1111-4111-8111-111111111111',
    '44444444-4444-4444-8444-444444444444',
    'stock.adjust', 'C', 'awaiting_approval',
    jsonb_build_object(
      'productId', '77777777-7777-4777-8777-777777777777',
      'newQuantity', 8,
      'reason', 'Test physical receipt'
    )
  );

insert into public.approvals (
  id, org_id, action_id, status, requested_by_agent, decided_by, decided_at, reason
) values (
  '66666666-6666-4666-8666-666666666666',
  '11111111-1111-4111-8111-111111111111',
  '55555555-5555-4555-8555-555555555555',
  'approved', 'operations', '22222222-2222-4222-8222-222222222222', now(), 'Approved legacy adjustment'
), (
  '99999999-9999-4999-8999-999999999999',
  '11111111-1111-4111-8111-111111111111',
  '88888888-8888-4888-8888-888888888888',
  'pending', 'operations', null, null, 'Pending adjustment test'
);

\echo 'SEEDED — approved legacy adjustment and pending adjustment RPC fixture'
