\set ON_ERROR_STOP on

-- Seed a row that reflects the pre-fix behavior: the approval is approved,
-- but the agent action was falsely marked executed without an order record.
insert into public.organizations (id, name, join_code)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'PO Backfill Verify', 'POBACKFILL');

insert into auth.users (id, email)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'po-backfill@example.org');
update public.profiles
set org_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', role = 'owner'
where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

insert into public.products (id, org_id, sku, name, reorder_level)
values (
  'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'PO-BACKFILL', 'PO Backfill Test Product', 10
);
insert into public.agent_runs (id, org_id, agent, trigger, status)
values (
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'operations', 'verify', 'completed'
);
insert into public.agent_actions (
  id, org_id, run_id, action_key, authority_level, status, payload, executed_by, executed_at
) values (
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  'purchase_order.prepare', 'C', 'executed',
  jsonb_build_object('productId', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'quantity', 5, 'note', 'Backfill test'),
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', now()
);
insert into public.approvals (
  id, org_id, action_id, status, requested_by_agent, decided_by, decided_at
) values (
  'ffffffff-ffff-4fff-8fff-ffffffffffff',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  'approved', 'operations', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', now()
);

\echo 'SEEDED — pre-fix approved action awaiting the purchase-order backfill'
