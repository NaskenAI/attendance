-- Profiles, roles, the super admin lock and the access-request flow.

-- Nothing in `public` is reachable through the API unless a migration grants it.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;

-- Helpers live here. The schema is not exposed by the API.
create schema private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create type public.user_role as enum ('super_admin', 'admin', 'pending', 'rejected', 'revoked');

-- The one place the super admin is defined. To change it, see "Changing the
-- super admin" in README.md: it takes a new migration.
create function private.super_admin_email() returns text
language sql immutable set search_path = ''
as $$ select 'sandeshgv@nasken.ai'::text $$;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique check (email = lower(email)),
  full_name text check (char_length(full_name) between 1 and 120),
  organisation text check (char_length(organisation) between 1 and 160),
  request_reason text check (char_length(request_reason) between 1 and 500),
  role public.user_role not null default 'pending',
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index profiles_role_created_idx on public.profiles (role, created_at);
create index profiles_decided_by_idx on public.profiles (decided_by);
create unique index profiles_single_super_admin on public.profiles (role) where role = 'super_admin';

-- Role helpers -------------------------------------------------------------
-- They read the table on every request, so a revoked admin loses access at
-- once instead of when their login token expires.

create function private.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('admin', 'super_admin')
  )
$$;

create function private.is_super_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'super_admin'
  )
$$;

grant execute on function private.is_admin(), private.is_super_admin() to authenticated;

-- Super admin lock ---------------------------------------------------------

create function private.guard_super_admin() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  locked_email constant text := private.super_admin_email();
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'profiles cannot be truncated' using errcode = '42501';
  end if;

  if tg_op in ('UPDATE', 'DELETE') and old.email = locked_email then
    if tg_op = 'DELETE' then
      raise exception 'the super admin cannot be deleted' using errcode = '42501';
    end if;
    if new.role <> 'super_admin' or new.email <> old.email or new.id <> old.id then
      raise exception 'the super admin cannot be changed' using errcode = '42501';
    end if;
  end if;

  if tg_op in ('INSERT', 'UPDATE') and new.role = 'super_admin' and new.email <> locked_email then
    raise exception 'only the configured account can be super admin' using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;

create trigger guard_super_admin
  before insert or update or delete on public.profiles
  for each row execute function private.guard_super_admin();

create trigger guard_super_admin_truncate
  before truncate on public.profiles
  for each statement execute function private.guard_super_admin();

-- Profile creation ---------------------------------------------------------
-- Uses only fields written by the auth server. raw_user_meta_data is ignored
-- because users can edit it themselves.

create function private.create_profile_for(target_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  select
    u.id,
    lower(u.email),
    nullif(left(btrim(i.identity_data ->> 'full_name'), 120), ''),
    case when lower(u.email) = private.super_admin_email()
      then 'super_admin' else 'pending' end::public.user_role
  from auth.users u
  join auth.identities i on i.user_id = u.id and i.provider = 'google'
  where u.id = target_id
    and u.email_confirmed_at is not null
    -- A password means the account was not created by Google sign-in.
    and coalesce(u.encrypted_password, '') = ''
    and i.identity_data ->> 'email_verified' = 'true'
    and lower(i.identity_data ->> 'email') = lower(u.email)
  limit 1
  on conflict do nothing;
end
$$;

create function private.on_auth_user_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.create_profile_for(new.id);
  return null;
end
$$;

create function private.on_auth_identity_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.create_profile_for(new.user_id);
  return null;
end
$$;

-- Google sign-in writes the user, the identity and the confirmation as
-- separate statements, so both tables are watched.
create trigger create_profile_on_user
  after insert or update of email_confirmed_at on auth.users
  for each row execute function private.on_auth_user_change();

create trigger create_profile_on_identity
  after insert or update on auth.identities
  for each row execute function private.on_auth_identity_change();

-- Row Level Security -------------------------------------------------------

alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;

create policy "read own profile, super admin reads all"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_super_admin()));

-- There are no insert, update or delete grants: profiles change only through
-- the two functions below.

-- Access requests ----------------------------------------------------------

create table private.access_request_attempts (
  user_id uuid not null references public.profiles (id) on delete cascade,
  attempted_at timestamptz not null default now()
);
create index access_request_attempts_idx on private.access_request_attempts (user_id, attempted_at);
alter table private.access_request_attempts enable row level security;

create function public.submit_access_request(
  p_full_name text, p_organisation text, p_reason text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  caller constant uuid := auth.uid();
begin
  -- The row lock makes simultaneous requests count one after another.
  perform 1 from public.profiles where id = caller and role = 'pending' for update;
  if not found then
    raise exception 'only a pending user can send an access request' using errcode = '42501';
  end if;

  delete from private.access_request_attempts
    where user_id = caller and attempted_at < now() - interval '1 hour';
  if (select count(*) from private.access_request_attempts where user_id = caller) >= 5 then
    raise exception 'too many requests, try again in an hour' using errcode = 'PT429';
  end if;
  insert into private.access_request_attempts (user_id) values (caller);

  update public.profiles
  set full_name = nullif(btrim(p_full_name), ''),
      organisation = nullif(btrim(p_organisation), ''),
      request_reason = nullif(btrim(p_reason), '')
  where id = caller;
end
$$;

-- Decisions ----------------------------------------------------------------

create type public.access_decision as enum ('approve', 'reject', 'revoke', 'restore');

create function public.decide_access(
  p_profile_id uuid, p_decision public.access_decision
) returns public.user_role
language plpgsql security definer set search_path = ''
as $$
declare
  current_role_value public.user_role;
  next_role public.user_role;
begin
  if not private.is_super_admin() then
    raise exception 'only the super admin can decide access' using errcode = '42501';
  end if;

  select role into current_role_value from public.profiles where id = p_profile_id for update;
  if not found then
    raise exception 'no such user' using errcode = 'P0002';
  end if;

  next_role := case
    when p_decision = 'approve' and current_role_value in ('pending', 'rejected') then 'admin'
    when p_decision = 'reject' and current_role_value = 'pending' then 'rejected'
    when p_decision = 'revoke' and current_role_value = 'admin' then 'revoked'
    when p_decision = 'restore' and current_role_value = 'revoked' then 'admin'
  end;
  if next_role is null then
    raise exception 'cannot % a user who is %', p_decision, current_role_value using errcode = '22023';
  end if;

  update public.profiles
  set role = next_role, decided_by = auth.uid(), decided_at = now()
  where id = p_profile_id;
  return next_role;
end
$$;

revoke execute on function
  public.submit_access_request(text, text, text),
  public.decide_access(uuid, public.access_decision)
  from public, anon;
grant execute on function
  public.submit_access_request(text, text, text),
  public.decide_access(uuid, public.access_decision)
  to authenticated;
