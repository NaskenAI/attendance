-- Moves someone between admin and employee, and adds tech leads: employees who
-- can also view or manage the one project they are on. What a tech lead may never
-- do, such as marking their own attendance, is refused here and not only in the pages.

-- The one check -----------------------------------------------------------------

-- An employee's level counts only for the project where they are active now.
create or replace function private.project_level(p_profile_id uuid, p_project_id uuid) returns public.access_level
language sql stable security definer set search_path = ''
as $$
  select case p.role
    when 'super_admin' then 'manage'::public.access_level
    when 'admin' then (select a.level from public.project_access a where a.profile_id = p.id and a.project_id = p_project_id)
    when 'employee' then (select a.level from public.project_access a
      join public.employees e on e.profile_id = a.profile_id and e.project_id = a.project_id and e.status = 'active'
      where a.profile_id = p.id and a.project_id = p_project_id)
  end
  from public.profiles p where p.id = p_profile_id
$$;

-- For lists across projects, which then leave out the projects this person cannot see.
create function private.sees_projects() returns boolean
language sql stable security definer set search_path = ''
as $$ select private.is_admin() or coalesce(private.can_view_project(private.my_project_id()), false) $$;

-- Who may join is for admins to say, even where a tech lead manages the project.
create function private.can_decide_requests(p_project_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select private.is_admin() and private.can_manage_project(p_project_id) $$;

revoke execute on function private.sees_projects(), private.can_decide_requests(uuid) from public, anon;
grant execute on function private.sees_projects(), private.can_decide_requests(uuid) to authenticated;

-- Giving and losing a level -------------------------------------------------------

create or replace function public.set_project_access(p_profile_id uuid, p_project_id uuid, p_level public.access_level default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  account_role public.user_role;
begin
  if not private.is_super_admin() then
    raise exception 'only the super admin can give access' using errcode = '42501';
  end if;
  -- Locked, so that access cannot be given to someone being revoked or archived right now.
  select role into account_role from public.profiles where id = p_profile_id for update;
  if account_role is null or account_role not in ('admin', 'employee') then
    raise exception 'this person is not an admin or an employee' using errcode = '22023';
  end if;
  if account_role = 'employee' and not exists (
    select 1 from public.employees where profile_id = p_profile_id and project_id = p_project_id and status = 'active')
  then
    raise exception 'an employee can lead only the project they are on' using errcode = '22023';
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

-- Nothing is carried from one role to the next. A tech lead stays an employee, so
-- this leaves their level alone.
drop trigger remove_access on public.profiles;
create trigger remove_access after update of role on public.profiles
  for each row when (old.role in ('admin', 'employee') and new.role <> old.role)
  execute function private.remove_access();

-- A tech lead's level goes with their place on the project.
create function private.remove_lead_level() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.project_access a using public.profiles p
  where a.profile_id = old.profile_id and a.project_id = old.project_id and p.id = a.profile_id and p.role <> 'admin';
  return null;
end
$$;
create trigger remove_lead_level after update of status, project_id, profile_id on public.employees
  for each row when (old.profile_id is not null and (new.status = 'archived' or new.project_id <> old.project_id
    or new.profile_id is distinct from old.profile_id))
  execute function private.remove_lead_level();
create trigger remove_lead_level_on_delete after delete on public.employees
  for each row when (old.profile_id is not null) execute function private.remove_lead_level();
revoke execute on function private.remove_lead_level() from public, anon, authenticated;

-- From admin to employee ---------------------------------------------------------

-- If they were on this project before, that record comes back, with its attendance
-- and reports. Details left empty then stay as they were.
create function public.make_employee(p_profile_id uuid, p_project_id uuid, p_full_name text, p_employee_id text default null,
  p_start_date date default null, p_level public.access_level default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  account public.profiles;
  saved uuid;
begin
  if not private.is_super_admin() then
    raise exception 'only the super admin can make someone an employee' using errcode = '42501';
  end if;
  -- The same order of locks as sync_employee_link.
  perform pg_advisory_xact_lock(hashtextextended(email, 0)) from public.profiles where id = p_profile_id;
  select * into account from public.profiles where id = p_profile_id and role = 'admin' for update;
  if not found then
    raise exception 'this person is not an admin' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects where id = p_project_id and not archived) then
    raise exception 'there is no such active project' using errcode = '22023';
  end if;

  -- First, because the link below is only made for someone who is not an admin.
  -- It also takes away their access to every project.
  update public.profiles set role = 'employee', decided_by = auth.uid(), decided_at = now() where id = account.id;

  select id into saved from public.employees where project_id = p_project_id and email = account.email
    order by status = 'active' desc, archived_at desc limit 1 for update;
  if found then
    update public.employees set status = 'active', full_name = btrim(p_full_name),
      employee_id = coalesce(nullif(btrim(p_employee_id), ''), employee_id), start_date = coalesce(p_start_date, start_date)
    where id = saved;
  else
    insert into public.employees (project_id, full_name, employee_id, email, start_date)
    values (p_project_id, btrim(p_full_name), nullif(btrim(p_employee_id), ''), account.email,
      coalesce(p_start_date, private.project_today(p_project_id)))
    returning id into saved;
  end if;
  if not exists (select 1 from public.employees where id = saved and profile_id = account.id) then
    raise exception 'this account no longer has a verified Google email' using errcode = '22023';
  end if;
  if p_level is not null then
    perform public.set_project_access(account.id, p_project_id, p_level);
  end if;
  perform private.write_audit('admin.made_employee', 'profile', account.id, p_project_id,
    jsonb_build_object('role', 'admin'), jsonb_build_object('role', 'employee'));
  return saved;
end
$$;

-- From employee to admin ---------------------------------------------------------

create function public.make_admin(p_employee_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  account public.profiles;
  project uuid;
begin
  if not private.is_super_admin() then
    raise exception 'only the super admin can make someone an admin' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p.email, 0))
    from public.employees e join public.profiles p on p.id = e.profile_id where e.id = p_employee_id;
  select p.* into account from public.profiles p join public.employees e on e.profile_id = p.id
    where e.id = p_employee_id and e.status = 'active' and p.role = 'employee' for update of p;
  if not found then
    raise exception 'this person is not an employee who has signed in' using errcode = '22023';
  end if;

  -- First, because archiving would otherwise put them back to waiting for approval.
  -- It also takes away their level as a tech lead.
  update public.profiles set role = 'admin', decided_by = auth.uid(), decided_at = now() where id = account.id;
  -- Archiving unlinks the record. Their attendance and reports stay with it.
  update public.employees set status = 'archived' where id = p_employee_id returning project_id into project;
  perform private.write_audit('employee.made_admin', 'profile', account.id, project,
    jsonb_build_object('role', 'employee'), jsonb_build_object('role', 'admin'));
end
$$;

revoke execute on function public.make_employee(uuid, uuid, text, text, date, public.access_level), public.make_admin(uuid) from public, anon;
grant execute on function public.make_employee(uuid, uuid, text, text, date, public.access_level), public.make_admin(uuid) to authenticated;

-- A tech lead never acts on themselves --------------------------------------------

-- Admins have no employee record, so these rules change nothing for them.
create function private.is_own_record(p_employee_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(p_employee_id = private.my_employee_id(), false) $$;
revoke execute on function private.is_own_record(uuid) from public, anon;
grant execute on function private.is_own_record(uuid) to authenticated;

drop policy "managers add attendance" on public.attendance;
create policy "managers add attendance, never their own" on public.attendance for insert to authenticated
  with check (private.can_manage_project(project_id) and not private.is_own_record(employee_id));
drop policy "managers clear attendance" on public.attendance;
create policy "managers clear attendance, never their own" on public.attendance for delete to authenticated
  using (private.can_manage_project(project_id) and not private.is_own_record(employee_id));

create or replace function public.set_attended(
  p_meeting_id uuid, p_employee_id uuid, p_attended boolean
) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  if not private.can_manage_project((select project_id from public.meetings where id = p_meeting_id)) then
    raise exception 'you cannot take attendance in this project' using errcode = '42501';
  end if;
  if private.is_own_record(p_employee_id) then
    raise exception 'you cannot take your own attendance' using errcode = '42501';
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
  where m.id = p_meeting_id and m.status = 'held' and not private.is_own_record(e.id)
    and private.was_active_on(e.start_date, e.archived_at, m.meeting_date, p.timezone)
  on conflict (meeting_id, employee_id) do nothing;
  get diagnostics added = row_count;
  return added;
end
$$;

-- Deleting a meeting would clear their own mark, or their own absence. So would
-- moving it to a day before they joined.
create function private.guard_own_meetings() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  zone text := (select timezone from public.projects where id = old.project_id);
begin
  if exists (select 1 from public.attendance where meeting_id = old.id and private.is_own_record(employee_id)) then
    if tg_op = 'DELETE' then
      raise exception 'you cannot delete a meeting you attended' using errcode = '42501';
    end if;
  elsif old.status = 'held' and exists (
    select 1 from public.employees e where e.project_id = old.project_id and private.is_own_record(e.id)
      and private.was_active_on(e.start_date, e.archived_at, old.meeting_date, zone)
      and (tg_op = 'DELETE' or not private.was_active_on(e.start_date, e.archived_at, new.meeting_date, zone)))
  then
    raise exception 'you cannot remove a meeting you were expected at' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end
$$;
create trigger guard_own_meetings before delete or update of meeting_date on public.meetings
  for each row execute function private.guard_own_meetings();

create or replace function public.reopen_report(p_report_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  report public.weekly_reports;
begin
  if not private.can_manage_employee((select employee_id from public.weekly_reports where id = p_report_id)) then
    raise exception 'you cannot reopen this report' using errcode = '42501';
  end if;
  if private.is_own_record((select employee_id from public.weekly_reports where id = p_report_id)) then
    raise exception 'you cannot reopen your own report' using errcode = '42501';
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

drop policy "managers edit employees" on public.employees;
create policy "managers edit employees, never themselves" on public.employees for update to authenticated
  using (private.can_manage_project(project_id) and not private.is_own_record(id))
  with check (private.can_manage_project(project_id) and not private.is_own_record(id));

-- Nor do they remove teammates, or decide who joins -------------------------------

create function private.guard_teammates() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  address text := nullif(lower(btrim(new.email)), '');
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and role = 'employee') then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.status = 'active' and new.status <> 'active' then
      raise exception 'only an admin can archive an employee' using errcode = '42501';
    end if;
    -- The account is linked by its email, so another email would lock them out.
    if old.profile_id is not null and address is distinct from old.email then
      raise exception 'only an admin can change the email of someone who has signed in' using errcode = '42501';
    end if;
    if address is not distinct from old.email and new.status = old.status then
      return new;
    end if;
  end if;
  -- Adding the email of someone who asked to join would let them in.
  if exists (select 1 from public.employee_requests where email = address) then
    raise exception 'this person asked to join, which an admin decides' using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger guard_teammates before insert or update of email, status on public.employees
  for each row execute function private.guard_teammates();
revoke execute on function private.guard_own_meetings(), private.guard_teammates() from public, anon, authenticated;

drop policy "read own employee request, managers read theirs" on public.employee_requests;
create policy "read own employee request, admins who manage read theirs" on public.employee_requests for select to authenticated
  using (profile_id = (select auth.uid()) or private.can_decide_requests(project_id));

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
  if not (private.can_decide_requests(request.project_id) and private.can_decide_requests(p_project_id)) then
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
  if found and not private.can_decide_requests(project) then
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

-- Lists that were for admins only --------------------------------------------------

create or replace function public.attendance_report(
  p_project_id uuid default null, p_period text default 'all',
  p_from date default null, p_to date default null, p_employee_id uuid default null,
  p_include_notes boolean default false
) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select private.attendance_report(p_project_id, p_period, p_from, p_to, p_employee_id, p_include_notes)
  where private.sees_projects()
$$;

create or replace function public.projects_overview(p_archived boolean default false, p_project_id uuid default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'employee_requests', (select count(*) from public.employee_requests r
      where r.status = 'open' and private.can_decide_requests(r.project_id)),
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
  where private.sees_projects()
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
  where private.sees_projects()
$$;

-- Emails -----------------------------------------------------------------------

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
            -- A tech lead gets the admins' digest, not both.
            and private.project_level(e.profile_id, project.id) is null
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

-- Not to the author, who may be the tech lead.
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
    and p.id is distinct from e.profile_id
  where r.id = p_report_id and r.status = 'submitted'
  on conflict (key) do nothing;
  get diagnostics added = row_count;
  return added;
end
$$;

-- A tech lead who manages the project can email the team, so their copies are logged too.
create or replace function public.log_sent_email(
  p_from text, p_to text[], p_subject text, p_attachment_names text[], p_message_id text, p_answers text[], p_received_id text)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  admin public.profiles;
  project uuid;
  conversation uuid;
  saved uuid;
  logged integer := 0;
begin
  select * into admin from public.profiles where email = p_from and role in ('admin', 'super_admin', 'employee');
  if not found then
    return 0;
  end if;
  perform pg_advisory_xact_lock(hashtext('receive ' || p_received_id));
  if exists (select 1 from public.emails where received_id = p_received_id) then
    return 0;
  end if;
  for project in
    select distinct e.project_id from public.employees e
    where e.email = any (p_to) and e.status = 'active' and private.project_level(admin.id, e.project_id) = 'manage'
  loop
    -- The same conversation when it answers an email that is already there.
    select c.id into conversation from public.email_conversations c join public.emails e on e.conversation_id = c.id
      where c.project_id = project and e.message_ids && p_answers order by e.happened_at desc limit 1;
    if conversation is null then
      insert into public.email_conversations (project_id, started_by, subject)
      values (project, admin.id, left(p_subject, 998)) returning id into conversation;
    else
      update public.email_conversations set last_activity_at = now() where id = conversation;
    end if;
    insert into public.emails (conversation_id, direction, from_address, subject, attachment_names, received_id, message_ids)
    values (conversation, 'sent', p_from, left(p_subject, 998), p_attachment_names, p_received_id, array_remove(array[nullif(p_message_id, '')], null))
    returning id into saved;
    insert into public.email_recipients (email_id, address, employee_id, status)
    select saved, e.email, e.id, 'sent' from public.employees e
    where e.email = any (p_to) and e.status = 'active' and e.project_id = project;
    logged := logged + 1;
  end loop;
  return logged;
end
$$;
