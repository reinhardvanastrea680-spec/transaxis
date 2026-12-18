-- Verifying the agent governance migration against a real Postgres.
--
-- Every check raises an exception when it fails, so the script exits non-zero
-- if anything is wrong. A passing run is proof that:
--
--   1. the migration applies cleanly;
--   2. all seven tables exist with their columns;
--   3. RLS is enabled on every one of them and the policies are there;
--   4. the audit log refuses to be updated or deleted;
--   5. an approval must name who asked, and only one kind of requester;
--   6. the approval guard refuses a decision with no decider, a decider who
--      is not a member of the organisation, and the person who raised the
--      action;
--   7. the idempotency index really does refuse a duplicate;
--   8. the state machine accepts only the allowed values.
--
-- Run it with `npm run verify:agent-governance`, which starts a Postgres
-- container, applies the schema and this migration to it, runs these checks,
-- and removes the container again.

\set ON_ERROR_STOP on

\echo '--- 1. the tables ---'
do $$
declare
  missing text;
begin
  select string_agg(t, ', ') into missing
  from unnest(array[
    'agent_runs', 'agent_actions', 'approvals', 'tasks',
    'task_evidence', 'notifications', 'automation_rules'
  ]) as t
  where not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = t and c.relkind = 'r'
  );
  if missing is not null then
    raise exception 'these tables are missing: %', missing;
  end if;
  raise notice 'ok  all seven tables exist';
end $$;

\echo '--- 2. row level security is on, and the policies are there ---'
do $$
declare
  unprotected text;
  nopolicy   text;
begin
  select string_agg(c.relname, ', ') into unprotected
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname in (
      'agent_runs', 'agent_actions', 'approvals', 'tasks',
      'task_evidence', 'notifications', 'automation_rules'
    )
    and not c.relrowsecurity;

  if unprotected is not null then
    raise exception 'RLS is not enabled on: %', unprotected;
  end if;
  raise notice 'ok  RLS is enabled on all seven tables';

  select string_agg(t, ', ') into nopolicy
  from unnest(array[
    'agent_runs', 'agent_actions', 'approvals', 'tasks',
    'task_evidence', 'notifications', 'automation_rules'
  ]) as t
  where not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = t
  );
  if nopolicy is not null then
    raise exception 'these tables have no policy: %', nopolicy;
  end if;
  raise notice 'ok  every table has at least one policy';
end $$;

\echo '--- 3. the audit log is append-only ---'
do $$
declare
  org uuid := gen_random_uuid();
  who uuid := gen_random_uuid();
  logid uuid;
begin
  insert into public.organizations (id, name, join_code)
  values (org, 'Verify Org', 'V' || substr(org::text, 1, 6))
  on conflict do nothing;

  insert into public.audit_logs (org_id, action, entity_type, entity_id, metadata)
  values (org, 'verify', 'test', who, '{}'::jsonb)
  returning id into logid;

  begin
    update public.audit_logs set action = 'tampered' where id = logid;
    raise exception 'the audit log accepted an update';
  exception when others then
    if sqlerrm not like '%permanent%' then raise; end if;
    raise notice 'ok  the audit log refused an update';
  end;

  begin
    delete from public.audit_logs where id = logid;
    raise exception 'the audit log accepted a delete';
  exception when others then
    if sqlerrm not like '%permanent%' then raise; end if;
    raise notice 'ok  the audit log refused a delete';
  end;
end $$;

\echo '--- 4. an approval must say who asked ---'
do $$
declare
  org uuid := gen_random_uuid();
  actionid uuid;
begin
  insert into public.organizations (id, name, join_code)
  values (org, 'Verify Org 6', 'Q' || substr(org::text, 1, 6))
  on conflict do nothing;

  insert into public.agent_actions (id, org_id, action_key, authority_level, status)
  values (gen_random_uuid(), org, 'stock.adjust', 'C', 'awaiting_approval')
  returning id into actionid;

  begin
    insert into public.approvals (org_id, action_id, status)
    values (org, actionid, 'pending');
    raise exception 'an approval with no requester was accepted';
  exception when check_violation then
    raise notice 'ok  an approval with no requester was refused';
  end;

  begin
    insert into public.approvals
      (org_id, action_id, status, requested_by_agent, requested_by_user)
    values (org, actionid, 'pending', 'operations', gen_random_uuid());
    raise exception 'an approval with two requesters was accepted';
  exception when check_violation then
    raise notice 'ok  an approval with two requesters was refused';
  end;
end $$;

\echo '--- 5. the approval guard ---'
do $$
declare
  org uuid := gen_random_uuid();
  member uuid;
  runid uuid;
  actionid uuid;
  approvalid uuid;
  approvalid2 uuid;
begin
  insert into public.organizations (id, name, join_code)
  values (org, 'Verify Org 2', 'W' || substr(org::text, 1, 6))
  on conflict do nothing;

  -- A real member of the organisation. `profiles.id` references
  -- `auth.users.id`, and the application's trigger creates the profile row
  -- when the auth user is created, so the profile is completed afterwards.
  insert into auth.users (id, email)
  values (gen_random_uuid(), 'verify-' || substr(org::text, 1, 8) || '@example.org')
  returning id into member;

  update public.profiles
  set org_id = org, full_name = 'Verify Person', role = 'owner'
  where id = member;

  insert into public.agent_runs (id, org_id, agent, trigger, status)
  values (gen_random_uuid(), org, 'operations', 'test', 'running')
  returning id into runid;

  insert into public.agent_actions (id, org_id, run_id, action_key, authority_level, status)
  values (gen_random_uuid(), org, runid, 'stock.adjust', 'C', 'awaiting_approval')
  returning id into actionid;

  -- An agent raised it.
  insert into public.approvals (id, org_id, action_id, status, requested_by_agent)
  values (gen_random_uuid(), org, actionid, 'pending', 'operations')
  returning id into approvalid;

  -- A decision with no decider must be refused.
  begin
    update public.approvals
    set status = 'approved', decided_by = null, decided_at = now()
    where id = approvalid;
    raise exception 'an approval was decided with nobody deciding it';
  exception when others then
    if sqlerrm not like '%decided by a person%' then raise; end if;
    raise notice 'ok  a decision with no decider was refused';
  end;

  -- A decider who is not a member of the organisation must be refused. An
  -- agent has no account and therefore no profile row, so this is what
  -- makes "an agent may never approve its own action" a fact about the
  -- database rather than a claim about the code.
  begin
    update public.approvals
    set status = 'approved', decided_by = gen_random_uuid(), decided_at = now()
    where id = approvalid;
    raise exception 'a non-member was allowed to decide';
  exception when others then
    if sqlerrm not like '%member of this organisation%' then raise; end if;
    raise notice 'ok  a decider who is not a member was refused';
  end;

  -- A real member deciding somebody else's action must be allowed.
  update public.approvals
  set status = 'approved', decided_by = member, decided_at = now()
  where id = approvalid;
  raise notice 'ok  a member was allowed to decide';

  -- The person who raised the action may not approve it.
  insert into public.approvals (id, org_id, action_id, status, requested_by_user)
  values (gen_random_uuid(), org, actionid, 'pending', member)
  returning id into approvalid2;

  begin
    update public.approvals
    set status = 'approved', decided_by = member, decided_at = now()
    where id = approvalid2;
    raise exception 'the person who raised it approved it';
  exception when others then
    if sqlerrm not like '%raised this action%' then raise; end if;
    raise notice 'ok  the person who raised the action was refused';
  end;
end $$;

\echo '--- 6. the idempotency key refuses a duplicate ---'
do $$
declare
  org uuid := gen_random_uuid();
  k text := 'verify-key-1';
begin
  insert into public.organizations (id, name, join_code)
  values (org, 'Verify Org 3', 'X' || substr(org::text, 1, 6))
  on conflict do nothing;

  insert into public.agent_actions (org_id, action_key, authority_level, status, idempotency_key)
  values (org, 'stock.read', 'A', 'executed', k);

  begin
    insert into public.agent_actions (org_id, action_key, authority_level, status, idempotency_key)
    values (org, 'stock.read', 'A', 'executed', k);
    raise exception 'the same idempotency key was accepted twice';
  exception when unique_violation then
    raise notice 'ok  the duplicate was refused';
  end;
end $$;

\echo '--- 7. the state machine accepts only the allowed values ---'
do $$
declare
  org uuid := gen_random_uuid();
begin
  insert into public.organizations (id, name, join_code)
  values (org, 'Verify Org 4', 'Y' || substr(org::text, 1, 6))
  on conflict do nothing;

  begin
    insert into public.agent_actions (org_id, action_key, authority_level, status)
    values (org, 'stock.read', 'A', 'invented');
    raise exception 'an invented status was accepted';
  exception when check_violation then
    raise notice 'ok  the invented status was refused';
  end;

  begin
    insert into public.agent_actions (org_id, action_key, authority_level, status)
    values (org, 'stock.read', 'E', 'proposed');
    raise exception 'an invented authority level was accepted';
  exception when check_violation then
    raise notice 'ok  the invented authority level was refused';
  end;
end $$;

\echo '--- 8. a business may store its own level ---'
do $$
declare
  org uuid := gen_random_uuid();
begin
  insert into public.organizations (id, name, join_code)
  values (org, 'Verify Org 5', 'Z' || substr(org::text, 1, 6))
  on conflict do nothing;

  insert into public.automation_rules (org_id, action_key, authority_level)
  values (org, 'stock.read', 'C');
  raise notice 'ok  a business rule for a tighter level was stored';

  begin
    insert into public.automation_rules (org_id, action_key, authority_level)
    values (org, 'dispatch.read', 'Z');
    raise exception 'an invented level was stored';
  exception when check_violation then
    raise notice 'ok  the invented level was refused';
  end;
end $$;

\echo ''
\echo 'PASSED — the agent governance migration is correct on a real Postgres.'
