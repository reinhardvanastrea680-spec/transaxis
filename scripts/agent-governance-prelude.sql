-- A stub for Supabase's auth and storage schemas, so the application's SQL
-- can run on a plain Postgres. The real project has GoTrue and Storage; this
-- only has to be shaped like them for the DDL to be valid.
create schema if not exists auth;

create table if not exists auth.users (
  id          uuid primary key default gen_random_uuid(),
  email       text unique,
  -- The application's trigger on `auth.users` reads this.
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

-- The signed-in user. The verification scripts set it with
-- `select set_config('request.jwt.claim.sub', '<uuid>', false)`.
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(
    current_setting('request.jwt.claim.sub', true),
    ''
  )::uuid;
$$;

-- A stub for Supabase Storage. The migrations create a bucket and policies
-- over its objects.
create schema if not exists storage;

create table if not exists storage.buckets (
  id     text primary key,
  name   text not null,
  public boolean not null default false
);

create table if not exists storage.objects (
  id         uuid primary key default gen_random_uuid(),
  bucket_id  text not null,
  name       text not null,
  owner      uuid
);

-- The path of a storage object, as a text array. Storage exposes this as
-- `storage.foldername(name)`.
create or replace function storage.foldername(name text)
returns text[]
language sql
immutable
as $$
  select string_to_array(name, '/');
$$;

-- The roles the migrations grant policies to.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role;
  end if;
end $$;
