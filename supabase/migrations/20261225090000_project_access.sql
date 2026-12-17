-- Admins see and act only in the projects the super admin gave them. 'view' is
-- read only. The super admin can always do everything, and has no rows here.

create type public.access_level as enum ('view', 'manage');

create table public.project_access (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  level public.access_level not null,
  granted_by uuid references public.profiles (id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (profile_id, project_id)
);
create index project_access_project_idx on public.project_access (project_id);
create index project_access_granted_by_idx on public.project_access (granted_by);

-- The one check -----------------------------------------------------------------

-- What someone may do in a project, or null. The rules, the pages and the emails
-- all ask this. Not callable by users: it would tell them about other people.
create function private.project_level(p_profile_id uuid, p_project_id uuid) returns public.access_level
language sql stable security definer set search_path = ''
as $$
  select case p.role
    when 'super_admin' then 'manage'::public.access_level
    when 'admin' then (select a.level from public.project_access a where a.profile_id = p.id and a.project_id = p_project_id)
  end
  from public.profiles p where p.id = p_profile_id
$$;

create function private.can_view_project(p_project_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select private.project_level(auth.uid(), p_project_id) is not null $$;

create function private.can_manage_project(p_project_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(private.project_level(auth.uid(), p_project_id) = 'manage', false) $$;

-- The same check as a list. A rule with "project_id in (select …)" asks once per
-- query, not once per row, which matters for tables with a row per person per meeting.
create function private.viewable_projects() returns setof uuid
language sql stable security definer set search_path = ''
as $$ select id from public.projects where private.can_view_project(id) $$;

create function private.can_view_employee(p_employee_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select private.can_view_project((select project_id from public.employees where id = p_employee_id)) $$;

create function private.can_manage_employee(p_employee_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select private.can_manage_project((select project_id from public.employees where id = p_employee_id)) $$;

revoke execute on function private.project_level(uuid, uuid), private.can_view_project(uuid), private.viewable_projects(), private.can_manage_project(uuid),
  private.can_view_employee(uuid), private.can_manage_employee(uuid) from public, anon;
revoke execute on function private.project_level(uuid, uuid) from authenticated;
grant execute on function private.can_view_project(uuid), private.viewable_projects(), private.can_manage_project(uuid),
  private.can_view_employee(uuid), private.can_manage_employee(uuid) to authenticated;

-- Giving access ------------------------------------------------------------------

alter table public.project_access enable row level security;
revoke all on public.project_access from anon, authenticated;
grant select on public.project_access to authenticated;
create policy "read own access, super admin reads all" on public.project_access for select to authenticated
  using (profile_id = (select auth.uid()) or (select private.is_super_admin()));

-- No level takes the access away.
create function public.set_project_access(p_profile_id uuid, p_project_id uuid, p_level public.access_level default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_super_admin() then
    raise exception 'only the super admin can give access' using errcode = '42501';
  end if;
  -- Locked, so that access cannot be given to someone being revoked right now.
  perform 1 from public.profiles where id = p_profile_id and role = 'admin' for update;
  if not found then
    raise exception 'this person is not an admin' using errcode = '22023';
  end if;
  if p_level is null then
    delete from public.project_access where profile_id = p_profile_id and project_id = p_project_id;
  else
    insert into public.project_access as a (profile_id, project_id, level, granted_by)
    values (p_profile_id, p_project_id, p_level, auth.uid())
    on conflict (profile_id, project_id) do update
      set level = excluded.level, granted_by = excluded.granted_by, granted_at = now()
      where a.level <> excluded.level;
  end if;
end
$$;

-- Every project that is active now. Later ones still have to be given.
create function public.manage_all_projects(p_profile_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_super_admin() then
    raise exception 'only the super admin can give access' using errcode = '42501';
  end if;
  perform public.set_project_access(p_profile_id, p.id, 'manage') from public.projects p where not p.archived;
end
$$;

revoke execute on function public.set_project_access(uuid, uuid, public.access_level), public.manage_all_projects(uuid) from public, anon;
grant execute on function public.set_project_access(uuid, uuid, public.access_level), public.manage_all_projects(uuid) to authenticated;

create function private.audit_access() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.write_audit(
    case tg_op when 'INSERT' then 'access.granted' when 'UPDATE' then 'access.changed' else 'access.removed' end,
    'profile', coalesce(new.profile_id, old.profile_id), coalesce(new.project_id, old.project_id),
    case when tg_op <> 'INSERT' then jsonb_build_object('level', old.level) end,
    case when tg_op <> 'DELETE' then jsonb_build_object('level', new.level) end);
  return null;
end
$$;
create trigger audit_access after insert or delete or update of level on public.project_access
  for each row execute function private.audit_access();

-- However someone stops being an admin, their access goes too.
create function private.remove_access() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.project_access where profile_id = new.id;
  return null;
end
$$;
create trigger remove_access after update of role on public.profiles
  for each row when (old.role = 'admin' and new.role <> 'admin') execute function private.remove_access();

-- A row rule cannot compare old with new, so this keeps archiving with the super admin.
create function private.guard_archiving() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is not null and not private.is_super_admin() then
    raise exception 'only the super admin can archive or restore a project' using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger guard_archiving before update on public.projects
  for each row when (old.archived is distinct from new.archived) execute function private.guard_archiving();

revoke execute on function private.audit_access(), private.remove_access(), private.guard_archiving() from public, anon, authenticated;

-- Row rules ----------------------------------------------------------------------

drop policy "admins read projects" on public.projects;
drop policy "admins add projects" on public.projects;
drop policy "admins edit projects" on public.projects;
create policy "admins read their projects" on public.projects for select to authenticated
  using (private.can_view_project(id));
create policy "super admin adds projects" on public.projects for insert to authenticated
  with check ((select private.is_super_admin()));
create policy "managers edit projects" on public.projects for update to authenticated
  using (private.can_manage_project(id)) with check (private.can_manage_project(id));

drop policy "admins read schedules" on public.project_schedules;
drop policy "admins add schedules from today" on public.project_schedules;
drop policy "admins replace schedules from today" on public.project_schedules;
create policy "admins read their projects' schedules" on public.project_schedules for select to authenticated
  using (private.can_view_project(project_id));
create policy "managers add schedules from today" on public.project_schedules for insert to authenticated
  with check (private.can_manage_project(project_id) and effective_from >= private.project_today(project_id));
create policy "managers replace schedules from today" on public.project_schedules for delete to authenticated
  using (private.can_manage_project(project_id) and effective_from >= private.project_today(project_id));

drop policy "admins read employees" on public.employees;
drop policy "admins add employees" on public.employees;
drop policy "admins edit employees" on public.employees;
create policy "admins read their projects' employees" on public.employees for select to authenticated
  using (project_id in (select private.viewable_projects()));
create policy "managers add employees" on public.employees for insert to authenticated
  with check (private.can_manage_project(project_id));
create policy "managers edit employees" on public.employees for update to authenticated
  using (private.can_manage_project(project_id))
  with check (private.can_manage_project(project_id));

drop policy "admins read meetings" on public.meetings;
drop policy "admins add meetings" on public.meetings;
drop policy "admins edit meetings" on public.meetings;
drop policy "admins delete meetings" on public.meetings;
create policy "admins read their projects' meetings" on public.meetings for select to authenticated
  using (project_id in (select private.viewable_projects()));
create policy "managers add meetings" on public.meetings for insert to authenticated
  with check (private.can_manage_project(project_id));
create policy "managers edit meetings" on public.meetings for update to authenticated
  using (private.can_manage_project(project_id))
  with check (private.can_manage_project(project_id));
create policy "managers delete meetings" on public.meetings for delete to authenticated
  using (private.can_manage_project(project_id));

drop policy "admins read attendance" on public.attendance;
drop policy "admins add attendance" on public.attendance;
drop policy "admins clear attendance" on public.attendance;
create policy "admins read their projects' attendance" on public.attendance for select to authenticated
  using (project_id in (select private.viewable_projects()));
create policy "managers add attendance" on public.attendance for insert to authenticated
  with check (private.can_manage_project(project_id));
create policy "managers clear attendance" on public.attendance for delete to authenticated
  using (private.can_manage_project(project_id));

drop policy "read own employee request, admins read all" on public.employee_requests;
create policy "read own employee request, managers read theirs" on public.employee_requests for select to authenticated
  using (profile_id = (select auth.uid()) or private.can_manage_project(project_id));

drop policy "admins manage files" on public.project_files;
create policy "admins read their projects' files" on public.project_files for select to authenticated
  using (private.can_view_project(project_id));
create policy "managers add files" on public.project_files for insert to authenticated
  with check (private.can_manage_project(project_id));
create policy "managers edit files" on public.project_files for update to authenticated
  using (private.can_manage_project(project_id))
  with check (private.can_manage_project(project_id));
create policy "managers delete files" on public.project_files for delete to authenticated
  using (private.can_manage_project(project_id));

drop policy "admins read repositories" on public.project_repositories;
drop policy "admins add repositories" on public.project_repositories;
drop policy "admins remove repositories" on public.project_repositories;
create policy "admins read their projects' repositories" on public.project_repositories for select to authenticated
  using (private.can_view_project(project_id));
create policy "managers add repositories" on public.project_repositories for insert to authenticated
  with check (private.can_manage_project(project_id));
create policy "managers remove repositories" on public.project_repositories for delete to authenticated
  using (private.can_manage_project(project_id));

drop policy "admins read github accounts" on public.github_accounts;
create policy "admins read their projects' github accounts" on public.github_accounts for select to authenticated
  using (private.can_view_employee(employee_id));

-- A draft stays private to its author.
drop policy "admins read submitted reports" on public.weekly_reports;
create policy "admins read their projects' submitted reports" on public.weekly_reports for select to authenticated
  using (status <> 'draft' and private.can_view_employee(employee_id));
drop policy "admins read activity" on public.report_activity;
create policy "admins read their projects' activity" on public.report_activity for select to authenticated
  using (exists (select 1 from public.weekly_reports r
    where r.id = report_id and r.status <> 'draft' and private.can_view_employee(r.employee_id)));

drop policy "admins read the email log" on public.email_log;
create policy "admins read their projects' email log" on public.email_log for select to authenticated
  using (private.can_view_project(project_id));

-- Functions ----------------------------------------------------------------------

-- private.is_admin() stays for questions about the person rather than a project:
-- may they have email settings, and do they get a report on all their projects.
-- attendance_report runs as the caller, so the row rules above already limit it.

create or replace function public.save_project(
  p_name text, p_timezone text, p_threshold integer, p_weekdays smallint[],
  p_start_time time default null, p_description text default null, p_start_date date default null,
  p_id uuid default null, p_weekly_reports boolean default true, p_report_due_weekday smallint default 1,
  p_share_reports boolean default false, p_remind_day_before boolean default false
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  saved uuid;
begin
  if not (case when p_id is null then private.is_super_admin() else private.can_manage_project(p_id) end) then
    raise exception 'you cannot save this project' using errcode = '42501';
  end if;
  if p_id is null then
    insert into public.projects (name, description, timezone, start_date, low_attendance_threshold,
      weekly_reports, report_due_weekday, share_reports, remind_day_before)
    values (p_name, p_description, p_timezone, p_start_date, p_threshold, p_weekly_reports, p_report_due_weekday,
      p_share_reports, p_remind_day_before)
    returning id into saved;
  else
    update public.projects set name = p_name, description = p_description, timezone = p_timezone,
      start_date = p_start_date, low_attendance_threshold = p_threshold,
      weekly_reports = p_weekly_reports, report_due_weekday = p_report_due_weekday,
      share_reports = p_share_reports, remind_day_before = p_remind_day_before
    where id = p_id returning id into saved;
  end if;
  if saved is not null then
    perform private.set_schedule(saved, p_weekdays, p_start_time);
  end if;
  return saved;
end
$$;

create or replace function public.save_scheduled_meeting(
  p_project_id uuid, p_date date, p_cancel_reason text default null
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  scheduled_time time;
  saved uuid;
begin
  if not private.can_manage_project(p_project_id) then
    raise exception 'you cannot start a meeting in this project' using errcode = '42501';
  end if;
  select id into saved from public.meetings where project_id = p_project_id and scheduled_for = p_date;
  if saved is not null then return saved; end if;

  select s.start_time into scheduled_time from private.scheduled_dates(p_project_id, p_date, p_date) as s;
  if scheduled_time is null or p_date > private.project_today(p_project_id) then
    raise exception 'no meeting is due on this date' using errcode = '22023';
  end if;
  insert into public.meetings (project_id, meeting_date, start_time, name, status, cancel_reason)
  values (p_project_id, p_date, scheduled_time, private.meeting_name(p_date, scheduled_time),
    case when p_cancel_reason is null then 'held' else 'cancelled' end::public.meeting_status, p_cancel_reason)
  on conflict do nothing returning id into saved;
  if saved is null then
    -- Someone else started it at the same moment, or moved another meeting here.
    select id into saved from public.meetings
    where project_id = p_project_id
      and (scheduled_for = p_date or (meeting_date = p_date and start_time = scheduled_time))
    order by scheduled_for = p_date desc nulls last limit 1;
  end if;
  return saved;
end
$$;

create or replace function public.set_attended(
  p_meeting_id uuid, p_employee_id uuid, p_attended boolean
) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  if not private.can_manage_project((select project_id from public.meetings where id = p_meeting_id)) then
    raise exception 'you cannot take attendance in this project' using errcode = '42501';
  end if;
  if not p_attended then
    delete from public.attendance where meeting_id = p_meeting_id and employee_id = p_employee_id;
    return;
  end if;
  if not exists (
    select 1 from public.meetings m
    join public.projects p on p.id = m.project_id
    join public.employees e on e.project_id = p.id
    where m.id = p_meeting_id and e.id = p_employee_id
      and private.was_active_on(e.start_date, e.archived_at, m.meeting_date, p.timezone)
  ) then
    raise exception 'this employee was not expected at this meeting' using errcode = '22023';
  end if;
  -- Ticking someone twice keeps the first admin as the one who marked them.
  insert into public.attendance (meeting_id, employee_id) values (p_meeting_id, p_employee_id)
  on conflict (meeting_id, employee_id) do nothing;
end
$$;

create or replace function public.mark_everyone_attended(p_meeting_id uuid) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  added integer;
begin
  if not private.can_manage_project((select project_id from public.meetings where id = p_meeting_id)) then
    raise exception 'you cannot take attendance in this project' using errcode = '42501';
  end if;
  insert into public.attendance (meeting_id, employee_id)
  select m.id, e.id
  from public.meetings m
  join public.projects p on p.id = m.project_id
  join public.employees e on e.project_id = p.id
  where m.id = p_meeting_id and m.status = 'held'
    and private.was_active_on(e.start_date, e.archived_at, m.meeting_date, p.timezone)
  on conflict (meeting_id, employee_id) do nothing;
  get diagnostics added = row_count;
  return added;
end
$$;

create or replace function public.save_meeting_notes(
  p_meeting_id uuid, p_notes text, p_version integer
) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  saved integer;
begin
  if not private.can_manage_project((select project_id from public.meetings where id = p_meeting_id)) then
    raise exception 'you cannot edit notes in this project' using errcode = '42501';
  end if;
  update public.meetings set notes = nullif(p_notes, '')
  where id = p_meeting_id and notes_version = p_version
  returning notes_version into saved;
  if saved is null then
    raise exception 'the notes were changed by someone else' using errcode = 'PT409';
  end if;
  return saved;
end
$$;

create or replace function public.reopen_report(p_report_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  report public.weekly_reports;
begin
  if not private.can_manage_employee((select employee_id from public.weekly_reports where id = p_report_id)) then
    raise exception 'you cannot reopen this report' using errcode = '42501';
  end if;
  update public.weekly_reports set status = 'reopened', reopened_at = now()
  where id = p_report_id and status = 'submitted' returning * into report;
  if not found then
    raise exception 'this report is not submitted' using errcode = 'P0002';
  end if;
  perform private.write_audit('report.reopened', 'report', report.employee_id,
    (select project_id from public.employees where id = report.employee_id), null,
    jsonb_build_object('week_start', report.week_start));
end
$$;

create or replace function public.disconnect_github(p_employee_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  removed text;
begin
  if not private.can_manage_employee(p_employee_id) and p_employee_id is distinct from private.my_employee_id() then
    raise exception 'you cannot disconnect this account' using errcode = '42501';
  end if;
  delete from public.github_accounts where employee_id = p_employee_id returning login into removed;
  if found then
    perform private.write_audit('github.disconnected', 'employee', p_employee_id,
      (select project_id from public.employees where id = p_employee_id), jsonb_build_object('login', removed), null);
  end if;
end
$$;

create or replace function public.employee_sign_in(p_employee_id uuid) returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  employee public.employees;
  account_role public.user_role;
begin
  if not private.can_view_employee(p_employee_id) then
    raise exception 'you cannot see this employee' using errcode = '42501';
  end if;
  select * into employee from public.employees where id = p_employee_id;
  if employee.email is null or employee.status = 'archived' then return 'none'; end if;
  if employee.profile_id is not null then return 'linked'; end if;
  select role into account_role from public.profiles where email = employee.email;
  return case when account_role in ('admin', 'super_admin') then 'admin'
    when account_role = 'revoked' then 'revoked' else 'waiting' end;
end
$$;

create or replace function public.approve_employee_request(
  p_profile_id uuid, p_full_name text, p_project_id uuid,
  p_employee_id text default null, p_start_date date default null
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  request public.employee_requests;
  added public.employees;
begin
  select * into request from public.employee_requests where profile_id = p_profile_id and status = 'open' for update;
  if not found then
    raise exception 'this request is no longer open' using errcode = 'P0002';
  end if;
  -- Both the project they asked for and the one they are added to.
  if not (private.can_manage_project(request.project_id) and private.can_manage_project(p_project_id)) then
    raise exception 'you cannot approve people into this project' using errcode = '42501';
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

create or replace function public.reject_employee_request(p_profile_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  project uuid;
begin
  select project_id into project from public.employee_requests where profile_id = p_profile_id and status = 'open';
  if found and not private.can_manage_project(project) then
    raise exception 'you cannot decide this request' using errcode = '42501';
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

create or replace function public.project_register(p_project_id uuid, p_limit integer default 12) returns jsonb
language sql stable security definer set search_path = ''
as $$ select private.meeting_register(p_project_id, null, p_limit) where private.can_view_project(p_project_id) $$;

create or replace function public.project_file_list(p_project_id uuid default null)
returns table (id uuid, title text, purpose text, kind public.file_kind, url text, added_by_name text,
  created_at timestamptz, can_edit boolean)
language sql stable security definer set search_path = ''
as $$
  select f.id, f.title, f.purpose, f.kind, f.url,
    coalesce((select e.full_name from public.employees e where e.profile_id = f.added_by limit 1), p.full_name),
    f.created_at, private.can_manage_project(f.project_id)
      or (f.added_by = auth.uid() and f.project_id = private.my_project_id())
  from public.project_files f left join public.profiles p on p.id = f.added_by
  where f.project_id = case when private.can_view_project(p_project_id) then p_project_id else private.my_project_id() end
  order by f.created_at desc, f.id
$$;

create or replace function public.projects_overview(p_archived boolean default false, p_project_id uuid default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'employee_requests', (select count(*) from public.employee_requests r
      where r.status = 'open' and private.can_manage_project(r.project_id)),
    -- Only the super admin can see or decide these. Someone who has not yet said
    -- what they want, or asked to join as an employee, is not asking to be an admin.
    'admin_requests', (select count(*) from public.profiles p
      where private.is_super_admin() and p.role = 'pending' and p.organisation is not null
        and not exists (select 1 from public.employee_requests r where r.profile_id = p.id and r.status = 'open')),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'can_manage', private.can_manage_project(p.id), 'timezone', p.timezone,
        'weekdays', coalesce(to_jsonb(schedule.weekdays), '[]'::jsonb),
        'start_time', to_char(schedule.start_time, 'HH24:MI'),
        'day', today,
        'today', meeting.details, 'next', upcoming.details, 'unrecorded', gap.day,
        'percent', private.attendance_report(p.id, 'custom', today - 29, today, null, false) #> '{figures,percent}',
        'reports', case when p.weekly_reports and not p.archived then reports.details end,
        'people', (select count(*) from public.employees e where e.project_id = p.id and e.status = 'active')
      ) order by lower(p.name), p.id)
      from public.projects p
      cross join lateral (select (now() at time zone p.timezone)::date as today) as clock
      left join lateral (
        select s.weekdays, s.start_time from public.project_schedules s
        where s.project_id = p.id order by s.effective_from desc limit 1) as schedule on true
      -- With more than one today, the one still to be started comes first: the others are in the list below it.
      left join lateral (
        select jsonb_build_object('start_time', to_char(m.start_time, 'HH24:MI'), 'status', m.status,
          'meeting_id', m.meeting_id,
          'attended', (select count(*) from public.attendance a where a.meeting_id = m.meeting_id),
          'expected', (select count(*) from public.employees e where e.project_id = p.id and (
            private.was_active_on(e.start_date, e.archived_at, today, p.timezone)
            or exists (select 1 from public.attendance a where a.meeting_id = m.meeting_id and a.employee_id = e.id)))
        ) as details
        from private.meetings_today(p.id, today) as m where not p.archived
        order by array_position(array['not_started', 'in_progress', 'done', 'cancelled'], m.status), m.start_time
        limit 1) as meeting on true
      left join lateral (
        select jsonb_build_object('day', n.day, 'start_time', to_char(n.start_time, 'HH24:MI')) as details
        from private.next_meeting(p.id, today) as n where not p.archived) as upcoming on true
      left join lateral (
        select max(d.day) as day from private.schedule_days(p.id, today - 7, today - 1, today) as d
        where d.status = 'not_recorded' and not p.archived) as gap on true
      left join lateral (
        select jsonb_build_object('week_start', private.week_of(today) - 7,
          'due_on', private.week_of(today) - 1 + p.report_due_weekday,
          'expected', count(*) filter (where w.status <> 'optional'),
          'submitted', count(*) filter (where w.status in ('submitted', 'late')),
          'missing', count(*) filter (where w.status = 'missing')) as details
        from private.report_weeks(p.id) as w where w.week_start = private.week_of(today) - 7) as reports on true
      where private.can_view_project(p.id)
        and case when p_project_id is null then p.archived = p_archived else p.id = p_project_id end), '[]'::jsonb))
  where private.is_admin()
$$;

create or replace function public.weekly_report_grid(
  p_project_id uuid default null, p_period text default 'all', p_from date default null, p_to date default null
) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with scope as (
    select p.id, p.name, p.archived, p.weekly_reports, period.*
    from public.projects p
    cross join lateral private.report_period(
      p_period, p_from, p_to, (now() at time zone p.timezone)::date, p.start_date) as period
    where (p_project_id is null or p.id = p_project_id) and private.can_view_project(p.id)
  ),
  -- A week belongs to a period when any of its days do.
  cells as (
    select s.id as project_id, w.* from scope s
    cross join lateral private.report_weeks(s.id) as w
    where (s.from_date is null or w.week_start + 6 >= s.from_date) and (s.to_date is null or w.week_start <= s.to_date)
  ),
  people as (
    select c.project_id, e.id, e.full_name, e.employee_id, e.status,
      jsonb_object_agg(c.week_start, jsonb_build_object('status', c.status,
        'report_id', case when c.status <> 'draft' then c.report_id end)) as weeks
    from cells c join public.employees e on e.id = c.employee_id
    group by c.project_id, e.id
    -- Someone who left is listed only where there is something to show.
    having e.status = 'active' or bool_or(c.status <> 'optional')
  )
  select jsonb_build_object(
    'from', (select min(from_date) from scope where p_project_id is not null or p_period <> 'project-start'),
    'to', (select max(to_date) from scope),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'weekly_reports', s.weekly_reports and not s.archived,
        'weeks', (select jsonb_agg(distinct c.week_start order by c.week_start) from cells c where c.project_id = s.id),
        'employees', (select jsonb_agg(jsonb_build_object('id', e.id, 'full_name', e.full_name,
          'employee_id', e.employee_id, 'archived', e.status = 'archived', 'weeks', e.weeks))
          from people e where e.project_id = s.id)
      ) order by s.name, s.id)
      from scope s where exists (select 1 from people e where e.project_id = s.id)), '[]'::jsonb))
  where private.is_admin()
$$;

create or replace function public.queue_report_emails(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  project record;
  week date;
  added integer := 0;
  step integer;
begin
  delete from public.email_log where created_at < p_now - interval '1 year';
  for project in
    select p.*, (p_now at time zone p.timezone)::date as today from public.projects p
    where p.weekly_reports and not p.archived order by p.id for update
  loop
    -- The newest week whose due day is over: due_on < today.
    week := private.week_of(project.today - 7 - project.report_due_weekday);
    if week > coalesce(project.last_digest_week, '-infinity') then
      update public.projects set last_digest_week = week where id = project.id;
      if exists (select 1 from private.report_weeks(project.id, null, p_now) w
                 where w.week_start = week and w.status <> 'optional') then
        insert into public.email_log (key, kind, project_id, week_start, recipient, profile_id, employee_id)
        select concat_ws(':', 'digest', project.id, week, who.id), 'digest', project.id, week,
          who.email, who.profile_id, who.employee_id
        from (
          select p.id, p.email, p.id as profile_id, null::uuid as employee_id
          from public.profiles p where private.project_level(p.id, project.id) is not null
          union all
          select e.id, e.email, null, e.id from public.employees e
          where e.project_id = project.id and e.status = 'active' and e.email is not null and project.share_reports
        ) as who
        on conflict (key) do nothing;
        get diagnostics step = row_count;
        added := added + step;
      end if;
    end if;

    -- Due tomorrow. A run that comes a day late still reminds on the due day.
    if project.remind_day_before then
      insert into public.email_log (key, kind, project_id, week_start, recipient, employee_id)
      select concat_ws(':', 'reminder', project.id, w.week_start, e.id), 'reminder', project.id, w.week_start, e.email, e.id
      from private.report_weeks(project.id, null, p_now) w join public.employees e on e.id = w.employee_id
      where w.due_on in (project.today, project.today + 1) and w.status in ('due', 'draft', 'reopened')
        and e.status = 'active' and e.email is not null
      on conflict (key) do nothing;
      get diagnostics step = row_count;
      added := added + step;
    end if;
  end loop;
  return added;
end
$$;

create or replace function public.queue_submission_emails(p_report_id uuid) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  added integer;
begin
  insert into public.email_log (key, kind, project_id, week_start, report_id, recipient, profile_id)
  select concat_ws(':', 'submission', r.id, extract(epoch from r.submitted_at), p.id), 'submission', e.project_id,
    r.week_start, r.id, p.email, p.id
  from public.weekly_reports r
  join public.employees e on e.id = r.employee_id
  join public.email_settings s on s.submissions
  join public.profiles p on p.id = s.profile_id and private.project_level(p.id, e.project_id) is not null
  where r.id = p_report_id and r.status = 'submitted'
  on conflict (key) do nothing;
  get diagnostics added = row_count;
  return added;
end
$$;

create or replace function private.is_email_wanted(l public.email_log, p_now timestamptz) returns boolean
language sql stable set search_path = ''
as $$
  select case
    when l.profile_id is not null then exists (
      select 1 from public.profiles p left join public.email_settings s on s.profile_id = p.id
      where p.id = l.profile_id and p.email = l.recipient
        and private.project_level(p.id, l.project_id) is not null
        and case l.kind
          when 'digest' then coalesce(s.digests, true)
          when 'submission' then coalesce(s.submissions, false)
            and exists (select 1 from public.weekly_reports r where r.id = l.report_id and r.status = 'submitted')
          else false end)
    else exists (
      select 1 from public.employees e
      join public.projects p on p.id = e.project_id
      left join public.email_settings s on s.profile_id = e.profile_id
      where e.id = l.employee_id and e.email = l.recipient and e.status = 'active' and e.project_id = l.project_id
        -- For someone who is also an admin, admin access wins: they get the admins' email only.
        and not exists (select 1 from public.profiles a where a.role in ('admin', 'super_admin') and lower(a.email) = lower(e.email))
        and case l.kind
          when 'digest' then p.share_reports and coalesce(s.digests, true)
          when 'reminder' then p.remind_day_before and exists (
            select 1 from private.report_weeks(p.id, e.id, p_now) w
            where w.week_start = l.week_start and w.status in ('due', 'draft', 'reopened')
              and w.due_on >= (p_now at time zone p.timezone)::date)
          else false end)
  end
$$;
