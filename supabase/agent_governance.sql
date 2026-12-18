-- =============================================================================
-- Agent governance — the foundation for AI-driven operations.
--
-- Transaxis is moving to Level 2: AI handles the routine administrative work
-- and people handle the physical work and the sensitive decisions. The model
-- chooses which operation it wants; this database decides whether it is
-- allowed, and keeps the record of what happened either way.
--
-- Five tables:
--
--   agent_runs       one row per agent execution — what woke it, what it was,
--                    which model, and how it ended.
--   agent_actions    one row per tool the agent called. This is the row the
--                    authority level is recorded on.
--   approvals        the human decision on an action that needed one.
--   tasks            the work an agent handed to a person, and its evidence.
--   notifications    what the agent told someone.
--
-- Plus `automation_rules`, which lets a business tighten or loosen an
-- authority level for itself. A large distributor and a small wholesaler do
-- not have the same appetite, and the rule is not the same for every tenant.
--
-- Two invariants are enforced in the database rather than in the application,
-- because an application bug must not be able to break them:
--
--   1. An approval can never be decided by the agent that asked for it.
--   2. An audit row can never be updated or deleted by anybody.
--
-- Every table is tenant-scoped with the same `org_id = current_org_id()`
-- shape as the rest of the application, and every table has RLS enabled.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- agent_runs
-- -----------------------------------------------------------------------------
create table if not exists public.agent_runs (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  agent         text not null,
  trigger       text not null default 'manual',
  trigger_ref   uuid,
  model         text,
  status        text not null default 'running'
                check (status in ('running', 'completed', 'failed', 'cancelled')),
  input         jsonb not null default '{}'::jsonb,
  output        jsonb not null default '{}'::jsonb,
  error         text,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  created_by    uuid references public.profiles(id) on delete set null
);

create index if not exists idx_agent_runs_org         on public.agent_runs(org_id);
create index if not exists idx_agent_runs_started     on public.agent_runs(org_id, started_at desc);

-- -----------------------------------------------------------------------------
-- agent_actions
--
-- The authority level is stored on the row rather than looked up when the row
-- is read, so the record of what was allowed at the time survives a later
-- change to the rules.
-- -----------------------------------------------------------------------------
create table if not exists public.agent_actions (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  run_id          uuid references public.agent_runs(id) on delete cascade,
  action_key      text not null,
  authority_level text not null check (authority_level in ('A', 'B', 'C', 'D')),
  status          text not null default 'proposed'
                  check (status in ('proposed', 'prepared', 'awaiting_approval',
                                    'executed', 'rejected', 'blocked', 'failed')),
  payload         jsonb not null default '{}'::jsonb,
  result          jsonb not null default '{}'::jsonb,
  reason          text,
  -- A repeated request with the same key is the SAME request, not a second
  -- one. An agent that times out and retries must not create a second
  -- delivery.
  idempotency_key text,
  proposed_at     timestamptz not null default now(),
  executed_at     timestamptz,
  executed_by     uuid references public.profiles(id) on delete set null
);

create index if not exists idx_agent_actions_org     on public.agent_actions(org_id, proposed_at desc);
create index if not exists idx_agent_actions_run     on public.agent_actions(run_id);
create index if not exists idx_agent_actions_status  on public.agent_actions(org_id, status);

-- One live action per idempotency key per organisation.
create unique index if not exists uq_agent_actions_idempotency
  on public.agent_actions(org_id, idempotency_key)
  where idempotency_key is not null;

-- -----------------------------------------------------------------------------
-- approvals
--
-- `decided_by` must be a real person. The trigger below refuses a decision
-- made by the person who raised the action, refuses a decision with no
-- decider at all, and refuses a decider who is not a member of this
-- organisation.
--
-- The requester is held in TWO columns rather than one, because the two
-- kinds of requester have different shapes: an agent has a name ('operations')
-- and no account, while a person has an account id and no name. One column
-- would have to hold either a uuid or a string, and then the guard would be
-- comparing a uuid to a string — which Postgres refuses outright.
--
-- Exactly one of the two must be set, so an approval always says who asked.
-- -----------------------------------------------------------------------------
create table if not exists public.approvals (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations(id) on delete cascade,
  action_id        uuid not null references public.agent_actions(id) on delete cascade,
  status           text not null default 'pending'
                   check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  -- The agent that asked, when an agent asked. Its name, not an account.
  requested_by_agent text,
  -- The person that asked, when a person asked.
  requested_by_user  uuid references public.profiles(id) on delete set null,
  reason           text,
  decided_by       uuid references public.profiles(id) on delete set null,
  decided_at       timestamptz,
  decision_note    text,
  created_at       timestamptz not null default now(),
  -- An approval always says who asked, and only one kind of requester.
  constraint approvals_one_requester
    check (num_nonnulls(requested_by_agent, requested_by_user) = 1)
);

create index if not exists idx_approvals_org    on public.approvals(org_id, status, created_at desc);
create index if not exists idx_approvals_action on public.approvals(action_id);

-- Nobody approves their own action.
--
-- Enforced here rather than in the application so that a bug in a route, a
-- server action or a future integration cannot grant an agent the authority
-- to approve itself.
--
-- Three rules:
--
--   1. A decision must name a decider. An approval that is "approved" with
--      nobody deciding it is not an approval.
--   2. The person who raised the action may not approve it.
--   3. The decider must be a member of this organisation. An agent has no
--      account and therefore no profile row, so this is what makes "an agent
--      may never approve its own action" a fact about the database rather
--      than a claim about the code.
create or replace function public.guard_approval_decision()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'pending' and new.decided_at is null then
    return new;
  end if;

  if new.decided_by is null then
    raise exception 'An approval must be decided by a person.';
  end if;

  if new.decided_by = new.requested_by_user then
    raise exception 'The person who raised this action may not approve it.';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = new.decided_by and p.org_id = new.org_id
  ) then
    raise exception 'An approval must be decided by a member of this organisation.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_approval_decision on public.approvals;
create trigger trg_guard_approval_decision
  before update on public.approvals
  for each row execute function public.guard_approval_decision();

-- -----------------------------------------------------------------------------
-- tasks
--
-- The work an agent handed to a person. A task is not closed by saying it is
-- done; it is closed when its evidence has been checked.
-- -----------------------------------------------------------------------------
create table if not exists public.tasks (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  title          text not null,
  detail         text,
  assigned_to    uuid references public.profiles(id) on delete set null,
  assigned_by    uuid references public.profiles(id) on delete set null,
  -- The agent that raised it, if an agent raised it.
  raised_by_agent text,
  status         text not null default 'pending'
                 check (status in ('pending', 'in_progress', 'overdue', 'completed',
                                   'cancelled')),
  priority       text not null default 'normal'
                 check (priority in ('low', 'normal', 'high', 'urgent')),
  -- The rules that decide whether the task can be closed. A dispatch, for
  -- example, needs a scan, a verified quantity and a release authorisation.
  completion_policy jsonb not null default '{}'::jsonb,
  due_at         timestamptz,
  completed_at   timestamptz,
  completed_by   uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now()
);

create index if not exists idx_tasks_org    on public.tasks(org_id, status, due_at);
create index if not exists idx_tasks_assign on public.tasks(org_id, assigned_to, status);

-- -----------------------------------------------------------------------------
-- task_evidence
--
-- The proof. Kept separate from the task so a task can carry several pieces
-- of evidence and so removing a piece does not remove the record that it
-- existed.
-- -----------------------------------------------------------------------------
create table if not exists public.task_evidence (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references public.organizations(id) on delete cascade,
  task_id      uuid not null references public.tasks(id) on delete cascade,
  kind         text not null,
  reference    text,
  payload      jsonb not null default '{}'::jsonb,
  submitted_by uuid references public.profiles(id) on delete set null,
  submitted_at timestamptz not null default now()
);

create index if not exists idx_task_evidence_task on public.task_evidence(task_id);

-- -----------------------------------------------------------------------------
-- notifications
-- -----------------------------------------------------------------------------
create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations(id) on delete cascade,
  recipient  uuid references public.profiles(id) on delete cascade,
  channel    text not null default 'in_app',
  kind       text not null,
  title      text not null,
  body       text,
  action_ref uuid,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_org   on public.notifications(org_id, created_at desc);
create index if not exists idx_notifications_unread on public.notifications(org_id, recipient) where read_at is null;

-- -----------------------------------------------------------------------------
-- automation_rules
--
-- A business's own answer to "may the AI do this without asking?". The
-- override is stored per organisation and never applies to any other.
-- -----------------------------------------------------------------------------
create table if not exists public.automation_rules (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  action_key      text not null,
  authority_level text not null check (authority_level in ('A', 'B', 'C', 'D')),
  conditions      jsonb not null default '{}'::jsonb,
  note            text,
  enabled         boolean not null default true,
  updated_by      uuid references public.profiles(id) on delete set null,
  updated_at      timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  unique (org_id, action_key)
);

-- -----------------------------------------------------------------------------
-- The audit log is append-only.
--
-- Every other table in the application can be corrected. This one cannot. A
-- correction is made by adding a new row, never by changing an old one.
-- -----------------------------------------------------------------------------
create or replace function public.guard_audit_log_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  raise exception 'Audit records are permanent. Add a correcting entry instead of changing this one.';
end;
$$;

drop trigger if exists trg_audit_log_immutable on public.audit_logs;
create trigger trg_audit_log_immutable
  before update or delete on public.audit_logs
  for each row execute function public.guard_audit_log_immutable();

-- -----------------------------------------------------------------------------
-- Row level security
--
-- The same shape as the rest of the application: a row is visible to the
-- members of the organisation that owns it, and to nobody else.
-- -----------------------------------------------------------------------------
alter table public.agent_runs      enable row level security;
alter table public.agent_actions   enable row level security;
alter table public.approvals       enable row level security;
alter table public.tasks           enable row level security;
alter table public.task_evidence   enable row level security;
alter table public.notifications   enable row level security;
alter table public.automation_rules enable row level security;

drop policy if exists "org members can view agent runs"       on public.agent_runs;
drop policy if exists "org members can view agent actions"    on public.agent_actions;
drop policy if exists "org members can view approvals"        on public.approvals;
drop policy if exists "org members can manage approvals"      on public.approvals;
drop policy if exists "org members can view tasks"            on public.tasks;
drop policy if exists "org members can manage tasks"          on public.tasks;
drop policy if exists "org members can view task evidence"    on public.task_evidence;
drop policy if exists "org members can submit task evidence"  on public.task_evidence;
drop policy if exists "org members can view notifications"    on public.notifications;
drop policy if exists "org members can update notifications"  on public.notifications;
drop policy if exists "org members can view automation rules" on public.automation_rules;
drop policy if exists "org members can manage automation rules" on public.automation_rules;

create policy "org members can view agent runs"
  on public.agent_runs for select
  using (org_id = public.current_org_id());

create policy "org members can view agent actions"
  on public.agent_actions for select
  using (org_id = public.current_org_id());

create policy "org members can view approvals"
  on public.approvals for select
  using (org_id = public.current_org_id());

create policy "org members can manage approvals"
  on public.approvals for update
  using (org_id = public.current_org_id())
  with check (org_id = public.current_org_id());

create policy "org members can view tasks"
  on public.tasks for select
  using (org_id = public.current_org_id());

create policy "org members can manage tasks"
  on public.tasks for all
  using (org_id = public.current_org_id())
  with check (org_id = public.current_org_id());

create policy "org members can view task evidence"
  on public.task_evidence for select
  using (org_id = public.current_org_id());

create policy "org members can submit task evidence"
  on public.task_evidence for insert
  with check (org_id = public.current_org_id());

create policy "org members can view notifications"
  on public.notifications for select
  using (org_id = public.current_org_id());

create policy "org members can update notifications"
  on public.notifications for update
  using (org_id = public.current_org_id())
  with check (org_id = public.current_org_id());

create policy "org members can view automation rules"
  on public.automation_rules for select
  using (org_id = public.current_org_id());

create policy "org members can manage automation rules"
  on public.automation_rules for all
  using (org_id = public.current_org_id())
  with check (org_id = public.current_org_id());
