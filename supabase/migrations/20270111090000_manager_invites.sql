-- The Owner adds managers by email. An invite says who and with what access; when someone signs in with Google
-- with that verified email, they become a manager at once, with exactly that access, and skip the request step.

create table public.manager_invites (
  id uuid primary key default gen_random_uuid(),
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  full_name text not null check (char_length(full_name) between 1 and 120 and full_name = btrim(full_name)),
  invited_by uuid references public.profiles (id) on delete set null,
  invited_at timestamptz not null default now(),
  -- Renewing moves this on. An invite that is past it does nothing.
  expires_at timestamptz not null default now() + interval '30 days',
  used_at timestamptz,
  used_by uuid references public.profiles (id) on delete set null,
  revoked_at timestamptz,
  check (used_at is null or revoked_at is null)
);
-- One open invite for each address. An expired one is still open until it is renewed or revoked.
create unique index manager_invites_open_idx on public.manager_invites (email) where used_at is null and revoked_at is null;
create index manager_invites_invited_by_idx on public.manager_invites (invited_by);
create index manager_invites_used_by_idx on public.manager_invites (used_by);

-- The projects an invite gives, and at which level.
create table public.manager_invite_access (
  invite_id uuid not null references public.manager_invites (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  level public.access_level not null,
  primary key (invite_id, project_id)
);
create index manager_invite_access_project_idx on public.manager_invite_access (project_id);

-- Only the Owner reads them. Every change goes through the functions below, which check the Owner themselves.
alter table public.manager_invites enable row level security;
alter table public.manager_invite_access enable row level security;
revoke all on public.manager_invites, public.manager_invite_access from anon, authenticated;
grant select on public.manager_invites, public.manager_invite_access to authenticated;
create policy "the owner reads invites" on public.manager_invites for select to authenticated
  using ((select private.is_super_admin()));
create policy "the owner reads what invites give" on public.manager_invite_access for select to authenticated
  using ((select private.is_super_admin()));

-- Using an invite at sign-in -----------------------------------------------------------------

-- Called on every sign-in, after the profile and any employee link are made. Only for an account that is waiting
-- (new, or asking to be a manager) and whose email Google verified; the email is the one the auth server wrote,
-- never one the person typed. Gives the invite's access and nothing more, on projects that are still open.
create function private.use_manager_invite(p_profile_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  account public.profiles;
  invite public.manager_invites;
begin
  -- The same lock as sync_employee_link and invite_manager, so a sign-in and a new invite see each other.
  perform pg_advisory_xact_lock(hashtextextended(email, 0)) from public.profiles where id = p_profile_id and email is not null;
  select * into account from public.profiles where id = p_profile_id for update;
  if not found or account.role <> 'pending' or not private.has_verified_google(account.id, account.email) then
    return;
  end if;
  -- An email can't be both an employee and a manager.
  if exists (select 1 from public.employees where email = account.email and status = 'active') then
    return;
  end if;
  select * into invite from public.manager_invites
    where email = account.email and used_at is null and revoked_at is null and expires_at > now() for update;
  if not found then
    return;
  end if;
  perform private.accept_manager_invite(invite, account.id);
end
$$;

-- Makes the account a manager with the invite's access, and marks the invite used. For use_manager_invite and
-- invite_manager only.
create function private.accept_manager_invite(p_invite public.manager_invites, p_profile_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.profiles set role = 'admin', decided_by = p_invite.invited_by, decided_at = now(),
    full_name = coalesce(full_name, p_invite.full_name)
  where id = p_profile_id;
  insert into public.project_access (profile_id, project_id, level, granted_by)
  select p_profile_id, a.project_id, a.level, p_invite.invited_by
  from public.manager_invite_access a join public.projects p on p.id = a.project_id and not p.archived
  where a.invite_id = p_invite.id
  on conflict (profile_id, project_id) do update set level = excluded.level, granted_by = excluded.granted_by, granted_at = now();
  update public.manager_invites set used_at = now(), used_by = p_profile_id where id = p_invite.id;
  perform private.write_audit('manager_invite.used', 'manager_invite', p_invite.id, p_profile_id, null,
    jsonb_build_object('email', p_invite.email, 'access', private.invite_access(p_invite.id)));
end
$$;

-- What an invite gives, for the audit log.
create function private.invite_access(p_invite_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('project_id', project_id, 'level', level) order by project_id), '[]'::jsonb)
  from public.manager_invite_access where invite_id = p_invite_id
$$;

create or replace function private.on_auth_user_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.create_profile_for(new.id);
  perform private.sync_employee_link(new.id);
  perform private.use_manager_invite(new.id);
  return null;
end
$$;
create or replace function private.on_auth_identity_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.create_profile_for(new.user_id);
  perform private.sync_employee_link(new.user_id);
  perform private.use_manager_invite(new.user_id);
  return null;
end
$$;

-- What the Owner does ------------------------------------------------------------------------

-- Checks a list of projects and levels: [{"project_id": ..., "level": "view" | "manage"}], each an open project once.
create function private.save_invite_access(p_invite_id uuid, p_access jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if jsonb_typeof(coalesce(p_access, '[]')) <> 'array' or exists (
    select 1 from jsonb_array_elements(coalesce(p_access, '[]')) as item
    where jsonb_typeof(item) <> 'object' or item ->> 'level' not in ('view', 'manage') or not exists (
      select 1 from public.projects p where p.id::text = item ->> 'project_id' and not p.archived))
  then
    raise exception 'choose open projects, each with View or Edit' using errcode = '22023';
  end if;
  if (select count(*) <> count(distinct item ->> 'project_id') from jsonb_array_elements(coalesce(p_access, '[]')) as item) then
    raise exception 'each project once' using errcode = '22023';
  end if;
  delete from public.manager_invite_access where invite_id = p_invite_id;
  insert into public.manager_invite_access (invite_id, project_id, level)
  select p_invite_id, (item ->> 'project_id')::uuid, (item ->> 'level')::public.access_level
  from jsonb_array_elements(coalesce(p_access, '[]')) as item;
end
$$;

-- Takes one of the day's emails for an invite, when one is left. The server sends it.
create function private.claim_invite_email(p_action text, p_entity text, p_id uuid, p_related uuid) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('claim_email'));
  if private.emails_left_today() < 1 then
    return false;
  end if;
  perform private.write_audit(p_action, p_entity, p_id, p_related, null, null);
  return true;
end
$$;

-- Adds a manager by email, for the Owner only. Says what stopped it, or what happened:
--   {"problem": "employee", "employee_id", "project_id", "name"}  an employee has this email: use Make manager there
--   {"problem": "manager"}                                          already a manager, or the Owner
--   {"problem": "former_manager", "left_on"}                        a manager who left: use Restore
--   {"problem": "confirm", "role", "decided_at"}                    rejected or revoked before: ask, then p_confirm
--   {"problem": "invited", "id"}                                    there is an open invite: change or renew it
--   {"status": "approved", "id"}                                    they had signed in and waited: now a manager
--   {"status": "invited", "id", "emailed"}                          waiting for them to sign in
-- With p_email, one of the day's emails is taken for the invite email when there is one left.
create function public.invite_manager(p_email text, p_full_name text, p_access jsonb, p_confirm boolean default false,
  p_email_them boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  address text := lower(btrim(coalesce(p_email, '')));
  account public.profiles;
  person public.employees;
  invite public.manager_invites;
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can add managers' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(address, 0));

  select * into person from public.employees where email = address and status = 'active' order by created_at desc limit 1;
  if found then
    return jsonb_build_object('problem', 'employee', 'employee_id', person.id, 'project_id', person.project_id, 'name', person.full_name);
  end if;
  select * into account from public.profiles where email = address for update;
  if account.role = 'employee' then
    select * into person from public.employees where profile_id = account.id order by created_at desc limit 1;
    return jsonb_build_object('problem', 'employee', 'employee_id', person.id, 'project_id', person.project_id, 'name', person.full_name);
  elsif account.role = 'admin' and account.left_on < private.org_today() then
    return jsonb_build_object('problem', 'former_manager', 'left_on', account.left_on);
  elsif account.role in ('admin', 'super_admin') then
    return jsonb_build_object('problem', 'manager');
  elsif account.role in ('rejected', 'revoked') and not coalesce(p_confirm, false) then
    return jsonb_build_object('problem', 'confirm', 'role', account.role, 'decided_at', account.decided_at);
  end if;
  select * into invite from public.manager_invites where email = address and used_at is null and revoked_at is null;
  if found then
    return jsonb_build_object('problem', 'invited', 'id', invite.id);
  end if;

  insert into public.manager_invites (email, full_name, invited_by) values (address, btrim(p_full_name), auth.uid())
  returning * into invite;
  perform private.save_invite_access(invite.id, p_access);
  perform private.write_audit('manager_invite.created', 'manager_invite', invite.id, account.id, null,
    jsonb_build_object('email', address, 'access', private.invite_access(invite.id)));

  -- Signed in already and waiting, or rejected or revoked and the Owner confirmed: a manager now.
  if account.id is not null then
    perform private.accept_manager_invite(invite, account.id);
    return jsonb_build_object('status', 'approved', 'id', invite.id);
  end if;
  return jsonb_build_object('status', 'invited', 'id', invite.id,
    'emailed', coalesce(p_email_them, false) and private.claim_invite_email('manager_invite.emailed', 'manager_invite', invite.id, null));
end
$$;

-- Changes what an open invite gives.
create function public.change_manager_invite(p_invite_id uuid, p_access jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  before jsonb;
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can change invites' using errcode = '42501';
  end if;
  perform 1 from public.manager_invites where id = p_invite_id and used_at is null and revoked_at is null for update;
  if not found then
    raise exception 'this invite is used or revoked' using errcode = 'PT409';
  end if;
  before := private.invite_access(p_invite_id);
  perform private.save_invite_access(p_invite_id, p_access);
  perform private.write_audit('manager_invite.changed', 'manager_invite', p_invite_id, null,
    jsonb_build_object('access', before), jsonb_build_object('access', private.invite_access(p_invite_id)));
end
$$;

create function public.revoke_manager_invite(p_invite_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can revoke invites' using errcode = '42501';
  end if;
  update public.manager_invites set revoked_at = now() where id = p_invite_id and used_at is null and revoked_at is null;
  if not found then
    raise exception 'this invite is used or revoked' using errcode = 'PT409';
  end if;
  perform private.write_audit('manager_invite.revoked', 'manager_invite', p_invite_id, null, null, null);
end
$$;

-- Another 30 days from now, for an open invite. Says whether an email was taken for it.
create function public.renew_manager_invite(p_invite_id uuid, p_email_them boolean default false) returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can renew invites' using errcode = '42501';
  end if;
  update public.manager_invites set expires_at = now() + interval '30 days'
  where id = p_invite_id and used_at is null and revoked_at is null;
  if not found then
    raise exception 'this invite is used or revoked' using errcode = 'PT409';
  end if;
  perform private.write_audit('manager_invite.renewed', 'manager_invite', p_invite_id, null, null, null);
  return coalesce(p_email_them, false) and private.claim_invite_email('manager_invite.emailed', 'manager_invite', p_invite_id, null);
end
$$;

-- Employees -------------------------------------------------------------------------------

-- For someone who can change the employee's project, right after adding them: takes one of the day's emails to tell
-- them how to sign in, at most one a day for each person, and only for someone who hasn't signed in. Null when not.
create function public.claim_sign_in_email(p_employee_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person public.employees;
begin
  select * into person from public.employees where id = p_employee_id;
  if not found or not private.can_manage_project(person.project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if person.email is null or person.profile_id is not null or person.status <> 'active' or exists (
    select 1 from public.audit_log l where l.action = 'employee_invite.emailed' and l.entity_id = person.id
      and l.created_at > now() - interval '1 day')
    or not private.claim_invite_email('employee_invite.emailed', 'employee', person.id, person.project_id)
  then
    return null;
  end if;
  return jsonb_build_object('email', person.email, 'name', person.full_name,
    'project', (select name from public.projects where id = person.project_id));
end
$$;

-- Whether an employee's record was ever used to sign in, for People. A leaver keeps their link, so it stays true.
create function public.signed_in(p public.employees) returns boolean
language sql stable security definer set search_path = ''
as $$ select p.profile_id is not null or exists (select 1 from public.employees e where e.person_id = p.person_id and e.profile_id is not null) $$;

revoke execute on function private.use_manager_invite(uuid), private.accept_manager_invite(public.manager_invites, uuid),
  private.invite_access(uuid), private.save_invite_access(uuid, jsonb), private.claim_invite_email(text, text, uuid, uuid),
  public.invite_manager(text, text, jsonb, boolean, boolean), public.change_manager_invite(uuid, jsonb),
  public.revoke_manager_invite(uuid), public.renew_manager_invite(uuid, boolean), public.claim_sign_in_email(uuid),
  public.signed_in(public.employees)
  from public, anon, authenticated;
grant execute on function public.invite_manager(text, text, jsonb, boolean, boolean), public.change_manager_invite(uuid, jsonb),
  public.revoke_manager_invite(uuid), public.renew_manager_invite(uuid, boolean), public.claim_sign_in_email(uuid),
  public.signed_in(public.employees)
  to authenticated;
