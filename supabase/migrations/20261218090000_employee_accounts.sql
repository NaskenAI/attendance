-- Employees sign in with Google. A verified Google email that matches an active
-- employee links the account to that employee. Anyone else can ask to be added.

-- The new value cannot be used until this transaction ends. Code that runs
-- before then compares the role as text.
alter type public.user_role add value 'employee';

-- Stop before changing anything if two active employees share an email.
do $$
declare
  clashes integer;
begin
  select count(*) into clashes from (
    select 1 from public.employees where email is not null and status = 'active'
    group by lower(btrim(email)) having count(*) > 1
  ) as repeated;
  if clashes > 0 then
    raise exception '% email addresses are used by more than one active employee. Make each one unique, then run this again.', clashes;
  end if;
end
$$;

-- Employees ------------------------------------------------------------------

drop trigger audit_employee on public.employees;

alter table public.employees
  -- The first day they are expected at meetings.
  add column start_date date,
  -- Their sign-in account. Set only by private.sync_employee_link.
  add column profile_id uuid unique references public.profiles (id) on delete set null;

update public.employees e
set start_date = (e.created_at at time zone p.timezone)::date,
    email = lower(btrim(e.email))
from public.projects p where p.id = e.project_id;

alter table public.employees
  alter column start_date set not null,
  add constraint employees_email_lower_check check (email = lower(btrim(email)));
create unique index employees_active_email_key on public.employees (email) where status = 'active';
grant insert (start_date), update (start_date) on public.employees to authenticated;

create or replace function private.prepare_employee() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  new.email := nullif(lower(btrim(new.email)), '');
  if new.start_date is null then
    select (new.created_at at time zone p.timezone)::date into new.start_date
    from public.projects p where p.id = new.project_id;
  end if;
  if new.status = 'active' then
    new.archived_at := null;
  elsif tg_op = 'INSERT' or old.status = 'active' then
    new.archived_at := now();
  end if;
  return new;
end
$$;

-- Linking an account has its own audit entries.
create trigger audit_employee
  after insert or update of full_name, employee_id, email, phone, notes, status, start_date or delete
  on public.employees for each row execute function private.audit_employee();

-- People are expected from their start date, not from the day they were typed in.
create function private.was_active_on(
  p_start_date date, p_archived_at timestamptz, p_date date, p_timezone text
) returns boolean
language sql stable set search_path = ''
as $$
  select p_start_date <= p_date
    and (p_archived_at is null or (p_archived_at at time zone p_timezone)::date >= p_date)
$$;
revoke execute on function private.was_active_on(date, timestamptz, date, text) from public, anon;
grant execute on function private.was_active_on(date, timestamptz, date, text) to authenticated;

-- Changes one expression in the functions that use it, and leaves the rest of
-- each as its own migration wrote it.
do $$
declare
  item regprocedure;
  source text;
begin
  foreach item in array array[
    'public.meeting_checklist(uuid)', 'public.set_attended(uuid, uuid, boolean)',
    'public.mark_everyone_attended(uuid)', 'public.attendance_report(uuid, text, date, date, uuid, boolean)'
  ]::regprocedure[] loop
    source := pg_get_functiondef(item);
    if source not like '%was_active_on(e.created_at,%' then
      raise exception '% is not the version this migration expects', item;
    end if;
    execute replace(source, 'was_active_on(e.created_at,', 'was_active_on(e.start_date,');
  end loop;
end
$$;
drop function private.was_active_on(timestamptz, timestamptz, date, text);

-- Employee requests ------------------------------------------------------------
-- One row for each account, so nobody can have two open. An approved request
-- is removed: the employee record and the audit log take its place.

create type public.employee_request_status as enum ('open', 'rejected');
create table public.employee_requests (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  email text not null,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
  employee_id text check (char_length(btrim(employee_id)) between 1 and 40),
  project_id uuid not null references public.projects (id) on delete cascade,
  status public.employee_request_status not null default 'open',
  reject_reason text check (char_length(btrim(reject_reason)) between 1 and 300),
  created_at timestamptz not null default now(),
  check (reject_reason is null or status = 'rejected')
);
create index employee_requests_project_idx on public.employee_requests (project_id);
alter table public.employee_requests enable row level security;
revoke all on public.employee_requests from anon, authenticated;
grant select on public.employee_requests to authenticated;
create policy "read own employee request, admins read all" on public.employee_requests
  for select to authenticated
  using (profile_id = (select auth.uid()) or (select private.is_admin()));

-- Linking accounts -------------------------------------------------------------

-- Reads only what the auth server wrote. Users can edit raw_user_meta_data.
create function private.has_verified_google(p_user_id uuid, p_email text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    join auth.identities i on i.user_id = u.id and i.provider = 'google'
    where u.id = p_user_id
      and u.email_confirmed_at is not null
      and coalesce(u.encrypted_password, '') = ''
      and i.identity_data ->> 'email_verified' = 'true'
      and lower(i.identity_data ->> 'email') = p_email
      and lower(u.email) = p_email
  )
$$;

-- Makes an account match the employee list: linked if an active employee has its
-- verified email, otherwise not. Admins stay admins, and a revoked admin stays
-- revoked.
create function private.sync_employee_link(p_profile_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  account public.profiles;
  linked public.employees;
  target public.employees;
begin
  -- Someone can sign in at the moment an admin adds them. Taking turns on the
  -- email makes the later of the two see the other.
  perform pg_advisory_xact_lock(hashtextextended(email, 0)) from public.profiles where id = p_profile_id;
  select * into account from public.profiles where id = p_profile_id for update;
  if not found then return; end if;

  if account.role in ('pending', 'rejected', 'employee') and private.has_verified_google(account.id, account.email) then
    select * into target from public.employees where email = account.email and status = 'active';
  end if;
  select * into linked from public.employees where profile_id = account.id;

  if linked.id is distinct from target.id then
    if linked.id is not null then
      update public.employees set profile_id = null where id = linked.id;
      perform private.write_audit('employee.unlinked', 'employee', linked.id, linked.project_id, null, null);
    end if;
    if target.id is not null then
      update public.employees set profile_id = account.id where id = target.id;
      perform private.write_audit('employee.linked', 'employee', target.id, target.project_id, null, null);
    end if;
  end if;

  if target.id is not null then
    update public.profiles set role = 'employee' where id = account.id and role <> 'employee';
  elsif account.role = 'employee' then
    update public.profiles set role = 'pending' where id = account.id;
  end if;
end
$$;

create function private.on_employee_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' and old.profile_id is not null then
    perform private.sync_employee_link(old.profile_id);
  end if;
  if tg_op <> 'DELETE' and new.email is not null then
    perform pg_advisory_xact_lock(hashtextextended(new.email, 0));
    perform private.sync_employee_link(p.id) from public.profiles p where p.email = new.email;
  end if;
  return null;
end
$$;
create trigger link_employee after insert or update of email, status or delete on public.employees
  for each row execute function private.on_employee_change();

-- Every sign-in writes the Google identity, so it also checks the link.
create or replace function private.on_auth_user_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.create_profile_for(new.id);
  perform private.sync_employee_link(new.id);
  return null;
end
$$;
create or replace function private.on_auth_identity_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.create_profile_for(new.user_id);
  perform private.sync_employee_link(new.user_id);
  return null;
end
$$;

-- An account that is no longer pending has nothing left to ask for.
create function private.close_employee_request() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.employee_requests where profile_id = new.id;
  return null;
end
$$;
create trigger close_employee_request after update of role on public.profiles
  for each row when (old.role = 'pending' and new.role <> 'pending')
  execute function private.close_employee_request();

-- Employee links are logged above, so this keeps to admin decisions.
drop trigger audit_profile_role on public.profiles;
create trigger audit_profile_role after update of role on public.profiles
  for each row when (old.role is distinct from new.role and old.role::text <> 'employee' and new.role::text <> 'employee')
  execute function private.audit_profile_role();

-- Asking to be added -------------------------------------------------------------

-- Project names, only for someone choosing the one they work on.
create function public.projects_to_join() returns table (id uuid, name text)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.name from public.projects p
  where not p.archived
    and exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'pending')
  order by p.name
$$;

create function public.submit_employee_request(
  p_full_name text, p_project_id uuid, p_employee_id text default null
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  account public.profiles;
begin
  select * into account from public.profiles where id = auth.uid() and role = 'pending' for update;
  if not found then
    raise exception 'only a pending user can ask to be added' using errcode = '42501';
  end if;
  if exists (select 1 from public.employee_requests where profile_id = account.id and status = 'open') then
    raise exception 'a request is already open' using errcode = 'PT409';
  end if;
  if not exists (select 1 from public.projects where id = p_project_id and not archived) then
    raise exception 'there is no such active project' using errcode = '22023';
  end if;

  -- Counted together with admin access requests.
  delete from private.access_request_attempts
    where user_id = account.id and attempted_at < now() - interval '1 hour';
  if (select count(*) from private.access_request_attempts where user_id = account.id) >= 5 then
    raise exception 'too many requests, try again in an hour' using errcode = 'PT429';
  end if;
  insert into private.access_request_attempts (user_id) values (account.id);

  delete from public.employee_requests where profile_id = account.id;
  insert into public.employee_requests (profile_id, email, full_name, employee_id, project_id)
  values (account.id, account.email, btrim(p_full_name), nullif(btrim(p_employee_id), ''), p_project_id);
end
$$;

-- Adds the employee. Their email then links the account, as for anyone added by
-- an admin. Without a start date they start today, so earlier meetings never
-- count as missed.
create function public.approve_employee_request(
  p_profile_id uuid, p_full_name text, p_project_id uuid,
  p_employee_id text default null, p_start_date date default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  request public.employee_requests;
  added public.employees;
begin
  if not private.is_admin() then
    raise exception 'only an admin can approve an employee' using errcode = '42501';
  end if;
  select * into request from public.employee_requests where profile_id = p_profile_id and status = 'open' for update;
  if not found then
    raise exception 'this request is no longer open' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.projects where id = p_project_id and not archived) then
    raise exception 'there is no such active project' using errcode = '22023';
  end if;

  insert into public.employees (project_id, full_name, employee_id, email, start_date)
  values (p_project_id, btrim(p_full_name), nullif(btrim(p_employee_id), ''), request.email,
    coalesce(p_start_date, private.project_today(p_project_id)))
  returning * into added;
  if not exists (select 1 from public.employees where id = added.id and profile_id = p_profile_id) then
    raise exception 'this account no longer has a verified Google email' using errcode = '22023';
  end if;
  perform private.write_audit('employee_request.approved', 'employee', added.id, added.project_id, null, null);
  return added.id;
end
$$;

create function public.reject_employee_request(p_profile_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  project uuid;
begin
  if not private.is_admin() then
    raise exception 'only an admin can reject an employee' using errcode = '42501';
  end if;
  update public.employee_requests set status = 'rejected', reject_reason = nullif(btrim(p_reason), '')
  where profile_id = p_profile_id and status = 'open'
  returning project_id into project;
  if not found then
    raise exception 'this request is no longer open' using errcode = 'P0002';
  end if;
  -- The reason is free text about a person, so it stays out of the log.
  perform private.write_audit('employee_request.rejected', 'profile', p_profile_id, project, null, null);
end
$$;

-- For the employee page: whether an email can sign in, without showing profiles.
create function public.employee_sign_in(p_employee_id uuid) returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  employee public.employees;
  account_role public.user_role;
begin
  if not private.is_admin() then
    raise exception 'only an admin can see this' using errcode = '42501';
  end if;
  select * into employee from public.employees where id = p_employee_id;
  if employee.email is null or employee.status = 'archived' then return 'none'; end if;
  if employee.profile_id is not null then return 'linked'; end if;
  select role into account_role from public.profiles where email = employee.email;
  return case when account_role in ('admin', 'super_admin') then 'admin'
    when account_role = 'revoked' then 'revoked' else 'waiting' end;
end
$$;

-- What an employee can do --------------------------------------------------------
-- No table policy lets an employee in. The employees and meetings tables hold
-- notes written by admins, and column grants cannot tell the two roles apart.

create function private.my_employee_id() returns uuid
language sql stable security definer set search_path = ''
as $$
  select e.id from public.employees e
  join public.profiles p on p.id = e.profile_id
  where p.id = (select auth.uid()) and p.role::text = 'employee' and e.status = 'active'
$$;

create function public.my_account() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', e.id, 'full_name', e.full_name, 'employee_id', e.employee_id, 'email', e.email,
    'start_date', e.start_date, 'project_name', p.name)
  from public.employees e join public.projects p on p.id = e.project_id
  where e.id = private.my_employee_id()
$$;

create function public.set_my_name(p_full_name text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.employees set full_name = btrim(p_full_name) where id = private.my_employee_id();
  if not found then
    raise exception 'only an employee can change their own name' using errcode = '42501';
  end if;
end
$$;

-- The report itself moves out of the API's reach, without its admin check. Each
-- public function then decides who may ask for what.
alter function public.attendance_report(uuid, text, date, date, uuid, boolean) set schema private;
do $$
declare
  source text := pg_get_functiondef('private.attendance_report(uuid, text, date, date, uuid, boolean)'::regprocedure);
  changed text;
begin
  changed := replace(replace(source,
    '(p_project_id is null or p.id = p_project_id) and private.is_admin()', '(p_project_id is null or p.id = p_project_id)'),
    'where private.is_admin() and (p_project_id is null', 'where (p_project_id is null');
  if changed like '%is_admin%' then
    raise exception 'attendance_report is not the version this migration expects';
  end if;
  execute changed;
end
$$;

-- Runs with the caller's rights, so Row Level Security applies as well.
create function public.attendance_report(
  p_project_id uuid default null, p_period text default 'all',
  p_from date default null, p_to date default null, p_employee_id uuid default null,
  p_include_notes boolean default false
) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select private.attendance_report(p_project_id, p_period, p_from, p_to, p_employee_id, p_include_notes)
  where private.is_admin()
$$;

-- The caller's own attendance. Meetings they were not expected at become null,
-- which keeps the positions in attended_at and missed_at right.
create function public.my_attendance(
  p_period text default 'all', p_from date default null, p_to date default null
) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'project', report -> 'project', 'from', report -> 'from', 'to', report -> 'to',
    'employees', report -> 'employees',
    'weeks', (select coalesce(jsonb_agg(w order by n), '[]'::jsonb)
      from jsonb_array_elements(report -> 'weeks') with ordinality as weeks (w, n) where (w ->> 'expected')::int > 0),
    'meetings', (select coalesce(jsonb_agg(case when (m ->> 'expected')::int > 0 then m end order by n), '[]'::jsonb)
      from jsonb_array_elements(report -> 'meetings') with ordinality as meetings (m, n)))
  from public.employees e
  cross join lateral private.attendance_report(e.project_id, p_period, p_from, p_to, e.id, false) as report
  where e.id = private.my_employee_id()
$$;

revoke execute on function
  private.has_verified_google(uuid, text), private.sync_employee_link(uuid), private.my_employee_id(),
  private.attendance_report(uuid, text, date, date, uuid, boolean),
  public.attendance_report(uuid, text, date, date, uuid, boolean),
  public.projects_to_join(), public.submit_employee_request(text, uuid, text),
  public.approve_employee_request(uuid, text, uuid, text, date), public.reject_employee_request(uuid, text),
  public.employee_sign_in(uuid), public.my_account(), public.set_my_name(text), public.my_attendance(text, date, date)
  from public, anon;
grant execute on function
  private.my_employee_id(),
  private.attendance_report(uuid, text, date, date, uuid, boolean),
  public.attendance_report(uuid, text, date, date, uuid, boolean),
  public.projects_to_join(), public.submit_employee_request(text, uuid, text),
  public.approve_employee_request(uuid, text, uuid, text, date), public.reject_employee_request(uuid, text),
  public.employee_sign_in(uuid), public.my_account(), public.set_my_name(text), public.my_attendance(text, date, date)
  to authenticated;
