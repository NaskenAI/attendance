-- Moves an employee to another project. The old project keeps their record as it
-- was, closed the day before they moved, and the new project gets a record of its
-- own. Both belong to one person: one sign-in, employee ID and GitHub account.

-- One person, several records ----------------------------------------------------

alter table public.employees
  add column person_id uuid not null default gen_random_uuid(),
  -- Deleting someone for good deletes the records they moved from too.
  add column moved_to uuid unique references public.employees (id) on delete cascade deferrable initially deferred,
  add column moved_on date,
  add constraint employees_moved_check check ((moved_to is null) = (moved_on is null) and (moved_to is null or status = 'archived'));
create index employees_person_idx on public.employees (person_id);

-- Still unique across people. Someone's earlier records repeat their own ID.
drop index public.employees_employee_id_key;
create unique index employees_employee_id_key on public.employees (lower(btrim(employee_id))) where moved_to is null;

create function private.records_of(p_employee_id uuid) returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select e.id from public.employees e
  where e.person_id = (select person_id from public.employees where id = p_employee_id)
$$;

create or replace function private.is_own_record(p_employee_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select p_employee_id is not null and p_employee_id in (select private.records_of(private.my_employee_id())) $$;

-- The account stays with the newest record.
create function private.github_id_of(p_employee_id uuid) returns bigint
language sql stable security definer set search_path = ''
as $$ select github_user_id from public.github_accounts where employee_id in (select private.records_of(p_employee_id)) $$;

revoke execute on function private.records_of(uuid), private.github_id_of(uuid) from public, anon;
grant execute on function private.records_of(uuid), private.github_id_of(uuid) to authenticated;

create or replace function private.prepare_employee() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  -- Closed for good. Only the database's own functions keep its name and ID in step.
  if tg_op = 'UPDATE' and current_user in ('anon', 'authenticated') and old.moved_to is not null then
    raise exception 'this person moved to another project' using errcode = '42501';
  end if;
  new.email := nullif(lower(btrim(new.email)), '');
  if new.start_date is null then
    select (new.created_at at time zone p.timezone)::date into new.start_date
    from public.projects p where p.id = new.project_id;
  end if;
  if new.status = 'active' then
    new.archived_at := null;
  elsif tg_op = 'INSERT' or old.status = 'active' then
    new.archived_at := now();
    if new.moved_on is not null then
      -- The day before is their last here.
      select (new.moved_on::timestamp at time zone p.timezone) - interval '1 second' into new.archived_at
      from public.projects p where p.id = new.project_id;
    end if;
  end if;
  return new;
end
$$;

create or replace function private.audit_employee() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- A move has an entry of its own.
  if tg_op <> 'DELETE' and (new.moved_to is not null or (tg_op = 'INSERT'
    and exists (select 1 from public.employees where moved_to = new.id))) then
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform private.write_audit('employee.created', 'employee', new.id, new.project_id, null, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    perform private.write_audit(
      case
        when old.status = 'active' and new.status = 'archived' then 'employee.archived'
        when old.status = 'archived' and new.status = 'active' then 'employee.restored'
        else 'employee.edited'
      end,
      'employee', new.id, new.project_id, to_jsonb(old), to_jsonb(new));
  else
    -- Permanent deletion also removes the employee's details from older
    -- entries. The action, ids, actor and time stay.
    update public.audit_log set before = null, after = null
      where entity in ('employee', 'attendance') and entity_id = old.id;
    perform private.write_audit('employee.deleted', 'employee', old.id, old.project_id, null, null);
  end if;
  return null;
end
$$;

-- A new name or ID shows on the earlier records too.
create function private.sync_earlier_records() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.employees set full_name = new.full_name, employee_id = new.employee_id
  where person_id = new.person_id and moved_to is not null;
  return null;
end
$$;
create trigger sync_earlier_records after update of full_name, employee_id on public.employees
  for each row when (new.moved_to is null and (new.full_name <> old.full_name or new.employee_id is distinct from old.employee_id))
  execute function private.sync_earlier_records();
revoke execute on function private.sync_earlier_records() from public, anon, authenticated;

drop policy "super admin deletes employees" on public.employees;
create policy "super admin deletes employees, with their earlier records" on public.employees for delete to authenticated
  using ((select private.is_super_admin()) and moved_to is null);

-- The move -----------------------------------------------------------------------

create function public.move_employee(p_employee_id uuid, p_project_id uuid, p_date date default null) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  person public.employees;
  saved public.employees;
  day date;
begin
  -- The same order of locks as sync_employee_link.
  perform pg_advisory_xact_lock(hashtextextended(email, 0)) from public.employees where id = p_employee_id and email is not null;
  select * into person from public.employees where id = p_employee_id for update;
  -- Both projects, and never a tech lead.
  if not coalesce(private.can_decide_requests(person.project_id) and private.can_decide_requests(p_project_id), false)
    or private.is_own_record(p_employee_id)
  then
    raise exception 'you cannot move this employee to this project' using errcode = '42501';
  end if;
  if person.status <> 'active' then
    raise exception 'this employee is not active' using errcode = '22023';
  end if;
  if p_project_id = person.project_id or not exists (select 1 from public.projects where id = p_project_id and not archived) then
    raise exception 'there is no such other active project' using errcode = '22023';
  end if;
  day := coalesce(p_date, private.project_today(person.project_id));
  if day > private.project_today(person.project_id) then
    raise exception 'the move date cannot be in the future' using errcode = 'PT422';
  elsif day < person.start_date then
    raise exception 'the move date is before they started' using errcode = 'PT422';
  end if;

  -- Closing the old record unlinks the account and ends any tech lead level.
  -- Adding the new one links it again.
  saved.id := gen_random_uuid();
  update public.employees set status = 'archived', moved_to = saved.id, moved_on = day where id = person.id;
  insert into public.employees (id, person_id, project_id, full_name, employee_id, email, phone, notes, start_date)
  values (saved.id, person.person_id, p_project_id, person.full_name, person.employee_id, person.email, person.phone, person.notes, day);
  select * into saved from public.employees where id = saved.id;
  if saved.profile_id is distinct from person.profile_id then
    raise exception 'this account no longer has a verified Google email' using errcode = '22023';
  end if;
  update public.github_accounts set employee_id = saved.id where employee_id = person.id;
  update public.weekly_reports set employee_id = saved.id
  where employee_id = person.id and status = 'draft' and week_start >= private.week_of(day);

  perform private.write_audit('employee.moved', 'employee', saved.id, p_project_id,
    jsonb_build_object('project', (select name from public.projects where id = person.project_id)),
    jsonb_build_object('project', (select name from public.projects where id = p_project_id), 'date', day));
  return saved.id;
end
$$;
revoke execute on function public.move_employee(uuid, uuid, date) from public, anon;
grant execute on function public.move_employee(uuid, uuid, date) to authenticated;

create or replace function public.make_employee(p_profile_id uuid, p_project_id uuid, p_full_name text, p_employee_id text default null,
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

  select id into saved from public.employees where project_id = p_project_id and email = account.email and moved_to is null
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

-- Reports on either project -------------------------------------------------------

create or replace function private.attendance_report(
  p_project_id uuid default null, p_period text default 'all',
  p_from date default null, p_to date default null, p_employee_id uuid default null,
  p_include_notes boolean default false
) returns jsonb
language sql stable set search_path = ''
as $$
  with scope as (
    select p.id, p.name, p.timezone, p.archived, p.low_attendance_threshold as threshold, today, period.*
    from public.projects p
    cross join lateral (select (now() at time zone p.timezone)::date as today) as clock
    cross join lateral private.report_period(p_period, p_from, p_to, today, p.start_date) as period
    where (p_project_id is null or p.id = p_project_id)
      -- For one person and no project: every project they have been on.
      and (p_project_id is not null or p_employee_id is null or p.id in (
        select e.project_id from public.employees e where e.id in (select private.records_of(p_employee_id))))
  ),
  held as (
    select m.id, m.project_id, m.meeting_date, m.start_time, m.name, m.notes, s.name as project_name, s.timezone,
      row_number() over (order by m.meeting_date, m.start_time, s.name, m.id) as position
    from scope s
    join public.meetings m on m.project_id = s.id
    where m.status = 'held' and m.meeting_date <= s.today
      and (s.from_date is null or m.meeting_date >= s.from_date)
      and (s.to_date is null or m.meeting_date <= s.to_date)
  ),
  -- One row for each employee expected at each meeting.
  expected as (
    select h.position, h.meeting_date, e.id as employee, a.employee_id is not null as attended
    from held h
    join public.employees e on e.project_id = h.project_id and (p_employee_id is null or e.id = p_employee_id
      or (p_project_id is null and e.id in (select private.records_of(p_employee_id))))
    left join public.attendance a on a.meeting_id = h.id and a.employee_id = e.id
    where a.employee_id is not null
      or private.was_active_on(e.start_date, e.archived_at, h.meeting_date, h.timezone)
  ),
  meeting_totals as (
    select h.*, count(x.employee) as expected, count(*) filter (where x.attended) as attended
    from held h left join expected x on x.position = h.position
    group by h.id, h.project_id, h.meeting_date, h.start_time, h.name, h.notes, h.project_name, h.timezone, h.position
  ),
  -- Scheduled dates up to today. Today counts once its meeting is started or cancelled.
  slots as (
    select s.id as project_id, s.name as project_name, s.timezone, d.day, d.start_time, d.status, m.cancel_reason
    from scope s
    cross join lateral private.schedule_days(s.id, s.from_date, least(s.to_date, s.today), s.today) as d
    left join public.meetings m on m.id = d.meeting_id
    where d.status <> 'not_started' and p_employee_id is null
  ),
  facts as (
    select project_id, project_name, meeting_date as day, 'meeting' as kind, expected, attended from meeting_totals
    union all
    select project_id, project_name, day, status, null, null from slots
  ),
  -- The same figures for each week, month and project, and for everything.
  tallies as (
    select unit, key, count(*) filter (where kind <> 'meeting') as scheduled,
      count(*) filter (where kind = 'meeting') as held,
      count(*) filter (where kind = 'cancelled') as cancelled,
      count(*) filter (where kind = 'not_recorded') as not_recorded,
      coalesce(sum(expected), 0)::bigint as expected, coalesce(sum(attended), 0)::bigint as attended,
      round(avg(attended), 1) as average_attended
    from facts cross join lateral (values
      ('week', date_trunc('week', day::timestamp)::date::text),
      ('month', date_trunc('month', day::timestamp)::date::text),
      ('project', project_id::text),
      ('all', '')) as units (unit, key)
    group by unit, key
  ),
  tally_lists as (
    select unit, jsonb_agg(jsonb_build_object(
      'key', key, 'project_name', s.name, 'scheduled', scheduled, 'held', held, 'cancelled', cancelled,
      'not_recorded', not_recorded, 'expected', expected, 'attended', attended,
      'average_attended', average_attended, 'percent', private.attendance_percent(attended, expected)
    ) order by s.name, key) as list
    from tallies left join scope s on unit = 'project' and s.id::text = key
    group by unit
  ),
  employee_totals as (
    select employee, count(*) as expected, count(*) filter (where attended) as attended,
      -- Positions in the list of meetings, for the register.
      coalesce(jsonb_agg(position order by position) filter (where attended), '[]'::jsonb) as attended_at,
      coalesce(jsonb_agg(position order by position) filter (where not attended), '[]'::jsonb) as missed_at
    from expected group by employee
  ),
  employee_rows as (
    select e.id, e.full_name, e.employee_id, e.status, e.moved_to, s.name as project_name, s.threshold,
      coalesce(t.expected, 0) as expected, coalesce(t.attended, 0) as attended,
      private.attendance_percent(t.attended, t.expected) as percent,
      coalesce(t.attended_at, '[]'::jsonb) as attended_at, coalesce(t.missed_at, '[]'::jsonb) as missed_at
    from scope s
    join public.employees e on e.project_id = s.id and (p_employee_id is null or e.id = p_employee_id
      or (p_project_id is null and e.id in (select private.records_of(p_employee_id))))
    left join employee_totals t on t.employee = e.id
    -- Archived people and projects appear only in periods that count for them.
    where t.expected > 0 or p_employee_id is not null
      or (e.status = 'active' and (not s.archived or p_project_id is not null))
  )
  select jsonb_build_object(
    'project', (select jsonb_build_object('id', id, 'name', name, 'timezone', timezone, 'threshold', threshold)
      from scope where p_project_id is not null),
    'from', (select min(from_date) from scope where p_project_id is not null or p_period <> 'project-start'),
    'to', (select max(to_date) from scope),
    'figures', coalesce((select list -> 0 from tally_lists where unit = 'all'), jsonb_build_object(
        'scheduled', 0, 'held', 0, 'cancelled', 0, 'not_recorded', 0, 'expected', 0, 'attended', 0,
        'average_attended', null, 'percent', null))
      || jsonb_build_object('low', (select count(*) from employee_rows where percent < threshold)),
    'meetings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'project_name', project_name, 'timezone', timezone, 'meeting_date', meeting_date,
        'start_time', to_char(start_time, 'HH24:MI'), 'name', name, 'expected', expected, 'attended', attended,
        'percent', private.attendance_percent(attended, expected),
        'notes', case when p_include_notes then notes end) order by position)
      from meeting_totals), '[]'::jsonb),
    'gaps', coalesce((
      select jsonb_agg(jsonb_build_object(
        'project_name', project_name, 'timezone', timezone, 'meeting_date', day, 'start_time', to_char(start_time, 'HH24:MI'),
        'status', status, 'cancel_reason', cancel_reason) order by day, start_time, project_name)
      from slots where status <> 'held'), '[]'::jsonb),
    'weeks', coalesce((select list from tally_lists where unit = 'week'), '[]'::jsonb),
    'months', coalesce((select list from tally_lists where unit = 'month'), '[]'::jsonb),
    'projects', coalesce((select list from tally_lists where unit = 'project'), '[]'::jsonb),
    'employees', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'full_name', full_name, 'employee_id', employee_id, 'project_name', project_name,
        'archived', status = 'archived', 'moved', moved_to is not null, 'expected', expected, 'attended', attended, 'missed', expected - attended,
        'percent', percent, 'low', coalesce(percent < threshold, false), 'threshold', threshold,
        'attended_at', attended_at, 'missed_at', missed_at))
      from employee_rows), '[]'::jsonb))
  where (p_project_id is null or exists (select 1 from scope))
$$;

create or replace function private.meeting_register(p_project_id uuid, p_employee_id uuid, p_limit integer) returns jsonb
language sql stable set search_path = ''
as $$
  with listed as (
    select m.id, m.meeting_date, m.start_time, m.status = 'cancelled' as cancelled, p.timezone,
      row_number() over (order by m.meeting_date desc, m.start_time desc, m.id) as back
    from public.projects p
    cross join lateral (select (now() at time zone p.timezone)::date as today) as clock
    join public.meetings m on m.project_id = p.id and m.meeting_date <= today
      and (m.status = 'cancelled' or m.finished_at is not null or m.meeting_date < today)
    where p.id = p_project_id
    order by back limit p_limit
  ),
  marks as (
    select e.id as employee, l.back, case when l.cancelled then 'not_expected'
      when a.employee_id is not null then 'attended'
      when private.was_active_on(e.start_date, e.archived_at, l.meeting_date, l.timezone) then 'missed'
      else 'not_expected' end as mark
    from listed l
    join public.employees e on e.project_id = p_project_id and (p_employee_id is null or e.id = p_employee_id)
    left join public.attendance a on a.meeting_id = l.id and a.employee_id = e.id
  ),
  totals as (
    select employee, jsonb_agg(mark order by back desc) as marks,
      count(*) filter (where mark = 'attended') as attended,
      count(*) filter (where mark <> 'not_expected') as expected
    from marks group by employee
  )
  select jsonb_build_object(
    'threshold', p.low_attendance_threshold,
    'meetings', coalesce((select jsonb_agg(jsonb_build_object('day', l.meeting_date,
      'start_time', to_char(l.start_time, 'HH24:MI'), 'cancelled', l.cancelled) order by l.back desc) from listed l), '[]'::jsonb),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'full_name', e.full_name, 'employee_id', e.employee_id,
        'archived', e.status = 'archived', 'moved', e.moved_to is not null, 'marks', coalesce(t.marks, '[]'::jsonb),
        'attended', coalesce(t.attended, 0), 'expected', coalesce(t.expected, 0),
        'percent', private.attendance_percent(t.attended, t.expected),
        'low', coalesce(private.attendance_percent(t.attended, t.expected) < p.low_attendance_threshold, false)))
      from public.employees e left join totals t on t.employee = e.id
      where e.project_id = p.id and (p_employee_id is null or e.id = p_employee_id)
        and (e.status = 'active' or t.expected > 0)), '[]'::jsonb))
  from public.projects p where p.id = p_project_id
$$;

create or replace function private.report_weeks(
  p_project_id uuid, p_employee_id uuid default null, p_now timestamptz default now())
returns table (employee_id uuid, week_start date, due_on date, status text, report_id uuid, late boolean)
language sql stable set search_path = ''
as $$
  with people as (
    select e.id, e.person_id, clock.today, p.report_due_weekday,
      (e.archived_at at time zone p.timezone)::date as left_on,
      case when p.weekly_reports and not p.archived then greatest(e.start_date, p.reports_from) end as begins
    from public.projects p
    join public.employees e on e.project_id = p.id
    cross join lateral (select (p_now at time zone p.timezone)::date as today) as clock
    where p.id = p_project_id and (p_employee_id is null or e.id = p_employee_id)
  ),
  weeks as (
    select person.id, day::date as week_start
    from people person
    cross join lateral generate_series(private.week_of(person.begins)::timestamp,
      private.week_of(least(person.today, person.left_on))::timestamp, interval '1 week') as day
    union
    select r.employee_id, r.week_start from public.weekly_reports r join people person on person.id = r.employee_id
  )
  select w.id, w.week_start, due.due_on,
    case
      when r.status = 'submitted' then case when r.late then 'late' else 'submitted' end
      when r.status is not null then r.status::text
      when w.week_start < person.begins or w.week_start + 6 > person.left_on then 'optional'
      -- They already reported on this week to the project they were on before, or went to.
      when exists (select 1 from public.weekly_reports other join public.employees o on o.id = other.employee_id
        where o.person_id = person.person_id and o.id <> person.id and other.week_start = w.week_start
          and other.status <> 'draft') then 'optional'
      when person.today > due.due_on then 'missing'
      else 'due'
    end, r.id, r.late
  from weeks w
  join people person on person.id = w.id
  left join public.weekly_reports r on r.employee_id = w.id and r.week_start = w.week_start
  cross join lateral (select coalesce(r.due_on, w.week_start + 6 + person.report_due_weekday) as due_on) as due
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
    select c.project_id, e.id, e.full_name, e.employee_id, e.status, e.moved_to,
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
          'employee_id', e.employee_id, 'archived', e.status = 'archived', 'moved', e.moved_to is not null, 'weeks', e.weeks))
          from people e where e.project_id = s.id)
      ) order by s.name, s.id)
      from scope s where exists (select 1 from people e where e.project_id = s.id)), '[]'::jsonb))
  where private.sees_projects()
$$;

-- Their own history, across projects ----------------------------------------------

create or replace function public.my_attendance(p_period text default 'all', p_from date default null, p_to date default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with me as (
    select e.*, (select count(*) from private.records_of(e.id)) > 1 as moved
    from public.employees e where e.id = private.my_employee_id()
  ), source as (
    select me.id, me.moved, private.attendance_report(case when not me.moved then me.project_id end, p_period, p_from, p_to, me.id, false) as report
    from me
  ), records as (
    select r from source cross join lateral jsonb_array_elements(report -> 'employees') as r
  ), totals as (
    select sum((r ->> 'expected')::bigint)::bigint as expected, sum((r ->> 'attended')::bigint)::bigint as attended,
      coalesce((select jsonb_agg(p) from records cross join lateral jsonb_array_elements(r -> 'attended_at') as p), '[]'::jsonb) as attended_at,
      coalesce((select jsonb_agg(p) from records cross join lateral jsonb_array_elements(r -> 'missed_at') as p), '[]'::jsonb) as missed_at
    from records
  )
  select jsonb_build_object(
    -- Null after a move: then each meeting names its own project.
    'project', report -> 'project', 'from', report -> 'from', 'to', report -> 'to',
    -- One row, whatever the number of projects, held against the present project's threshold.
    'employees', (select jsonb_agg(r || jsonb_build_object('expected', t.expected, 'attended', t.attended, 'missed', t.expected - t.attended,
        'percent', private.attendance_percent(t.attended, t.expected),
        'low', coalesce(private.attendance_percent(t.attended, t.expected) < (r ->> 'threshold')::numeric, false),
        'attended_at', t.attended_at, 'missed_at', t.missed_at))
      from records cross join totals t where r ->> 'id' = source.id::text),
    'weeks', (select coalesce(jsonb_agg(w order by n), '[]'::jsonb)
      from jsonb_array_elements(report -> 'weeks') with ordinality as weeks (w, n) where (w ->> 'expected')::int > 0),
    'meetings', (select coalesce(jsonb_agg(case when (m ->> 'expected')::int > 0 then m end order by n), '[]'::jsonb)
      from jsonb_array_elements(report -> 'meetings') with ordinality as meetings (m, n)))
  from source
$$;

-- Each week once. Where two projects have it, the one with a report counts, then
-- the one that expects it, then the newer.
create function private.my_weeks()
returns table (employee_id uuid, project_name text, week_start date, due_on date, status text, report_id uuid, late boolean)
language sql stable security definer set search_path = ''
as $$
  select distinct on (w.week_start) e.id, p.name, w.week_start, w.due_on, w.status, w.report_id, w.late
  from public.employees e
  join public.projects p on p.id = e.project_id
  cross join lateral private.report_weeks(e.project_id, e.id) as w
  where e.id in (select private.records_of(private.my_employee_id()))
  order by w.week_start desc, w.report_id is null, w.status = 'optional', e.moved_to is not null, e.created_at desc
$$;
revoke execute on function private.my_weeks() from public, anon, authenticated;

drop function public.my_report_weeks();
create function public.my_report_weeks()
returns table (week_start date, due_on date, status text, report_id uuid, late boolean, project_name text)
language sql stable security definer set search_path = ''
as $$ select week_start, due_on, status, report_id, late, project_name from private.my_weeks() order by week_start desc $$;
revoke execute on function public.my_report_weeks() from public, anon;
grant execute on function public.my_report_weeks() to authenticated;

create or replace function public.save_my_report(
  p_week_start date, p_done text, p_next_steps text, p_blockers text, p_submit boolean default false
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  me public.employees;
  due date;
  today date;
  saved public.weekly_reports;
begin
  -- Locked first, so that a move waits for this or this for the move.
  perform 1 from public.employees where id = private.my_employee_id() for update;
  if not found then
    raise exception 'only an employee can write a report' using errcode = '42501';
  end if;
  select w.due_on into due from private.my_weeks() as w where w.week_start = p_week_start;
  if due is null then
    raise exception 'there is no report for this week' using errcode = '22023';
  end if;
  select e.* into me from private.my_weeks() as w join public.employees e on e.id = w.employee_id where w.week_start = p_week_start;
  today := private.project_today(me.project_id);

  insert into public.weekly_reports as r (employee_id, week_start, done, next_steps, blockers)
  values (me.id, p_week_start, coalesce(p_done, ''), coalesce(p_next_steps, ''), coalesce(p_blockers, ''))
  on conflict (employee_id, week_start) do update
    set done = excluded.done, next_steps = excluded.next_steps, blockers = excluded.blockers, updated_at = now()
    where r.status <> 'submitted'
  returning * into saved;
  if saved.id is null then
    raise exception 'this report was already submitted' using errcode = 'PT409';
  end if;

  if p_submit then
    update public.weekly_reports
    set status = 'submitted', submitted_at = now(), due_on = due, late = coalesce(late, today > due)
    where id = saved.id returning * into saved;
    -- The text stays out of the log, as with meeting notes.
    perform private.write_audit('report.submitted', 'report', me.id, me.project_id, null,
      jsonb_build_object('week_start', saved.week_start, 'late', saved.late));
  end if;
  return saved.id;
end
$$;

drop policy "employees read own reports" on public.weekly_reports;
create policy "employees read own reports" on public.weekly_reports for select to authenticated
  using (employee_id in (select private.records_of((select private.my_employee_id()))));
drop policy "employees read own activity" on public.report_activity;
create policy "employees read own activity" on public.report_activity for select to authenticated
  using (exists (select 1 from public.weekly_reports r where r.id = report_id
    and r.employee_id in (select private.records_of((select private.my_employee_id())))));
drop policy "admins read requests, employees their own" on public.review_requests;
create policy "admins read requests, employees their own" on public.review_requests for select to authenticated
  using (project_id in (select private.viewable_projects())
    or requester_id in (select private.records_of((select private.my_employee_id())))
    or reviewer_id in (select private.records_of((select private.my_employee_id()))));

-- Every record of the signed-in employee, the present one included.
create function public.my_records() returns setof uuid
language sql stable security definer set search_path = ''
as $$ select private.records_of(private.my_employee_id()) $$;
revoke execute on function public.my_records() from public, anon;
grant execute on function public.my_records() to authenticated;

-- GitHub --------------------------------------------------------------------------

-- The account on an employee's page, also after they moved away.
create function public.employee_github(p_employee_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select login from public.github_accounts
  where private.can_view_employee(p_employee_id) and employee_id in (select private.records_of(p_employee_id))
$$;
revoke execute on function public.employee_github(uuid) from public, anon;
grant execute on function public.employee_github(uuid) to authenticated;

create or replace function public.begin_activity(p_report_id uuid, p_retry boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  report public.weekly_reports;
  account public.github_accounts;
  zone text;
  from_day date;
  until_day date;
  repositories jsonb;
  attempt public.report_activity;
begin
  select * into report from public.weekly_reports where id = p_report_id and status = 'submitted' for update;
  if not found then return null; end if;
  -- Someone who moved took their GitHub account with them.
  select * into account from public.github_accounts where employee_id in (select private.records_of(report.employee_id));
  if not found then return null; end if;
  -- What they did before the day they moved counts for the old project, and from that day for the new one.
  from_day := greatest(report.week_start, (select moved_on from public.employees where moved_to = report.employee_id));
  until_day := least(report.week_start + 7, (select moved_on from public.employees where id = report.employee_id));
  if until_day <= from_day then return null; end if;
  select p.timezone, jsonb_agg(g.full_name order by lower(g.full_name)) into zone, repositories
  from public.employees e
  join public.projects p on p.id = e.project_id
  join public.project_repositories g on g.project_id = p.id
  where e.id = report.employee_id group by p.timezone;
  if repositories is null then return null; end if;

  select * into attempt from public.report_activity where report_id = p_report_id;
  -- An attempt that has run for two minutes has died.
  if p_retry and attempt.status = 'collecting' and attempt.started_at > now() - interval '2 minutes' then
    return null;
  end if;
  if p_retry and attempt.retries >= 5 then
    raise exception 'this report was retried five times' using errcode = 'PT429';
  end if;

  insert into public.report_activity as a (report_id, retries) values (p_report_id, p_retry::int)
  on conflict (report_id) do update
    set status = 'collecting', run = gen_random_uuid(), started_at = now(), retries = a.retries + p_retry::int
  returning * into attempt;
  return jsonb_build_object('run', attempt.run, 'github_user_id', account.github_user_id,
    'from', from_day::timestamp at time zone zone,
    'until', until_day::timestamp at time zone zone,
    'repositories', repositories);
end
$$;

create or replace function private.waiting_requests(p_project_id uuid)
returns table (pull_request_id uuid, requester_id uuid, reviewer_id uuid, since timestamptz)
language sql stable set search_path = ''
as $$
  select q.pull_request_id, q.requester_id, q.reviewer_id, min(q.requested_at)
  from public.review_requests q
  join public.pull_requests p on p.id = q.pull_request_id and p.state = 'open'
  where q.project_id = p_project_id and q.email_status <> 'failed' and not exists (
    select 1 from public.pr_reviews v
    where v.pull_request_id = p.id and v.reviewer_id = private.github_id_of(q.reviewer_id) and v.submitted_at >= q.requested_at)
  group by 1, 2, 3
$$;

create or replace function private.review_requests_left(p_employee_id uuid) returns integer
language sql stable security definer set search_path = ''
as $$
  select greatest(0, 10 - count(*))::integer from public.review_requests
  where requester_id in (select private.records_of(p_employee_id)) and email_status <> 'failed'
    and requested_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
$$;

create or replace function public.my_reviews() returns jsonb
language sql stable security definer set search_path = ''
as $$
  with me as (
    select e.id, e.person_id, e.project_id, private.my_github_id() as github_id, p.timezone,
      (private.project_today(p.id) - 29)::timestamp at time zone p.timezone as starts
    from public.employees e join public.projects p on p.id = e.project_id where e.id = private.my_employee_id()
  ), pulls as (
    -- In every project they have been on. Two projects can use the same repository.
    select distinct on (p.id) p.*, r.full_name from me
    join public.employees past on past.person_id = me.person_id
    join public.project_repositories r on r.project_id = past.project_id
    join public.pull_requests p on p.repo = lower(r.full_name)
  ), asked as (
    select distinct on (q.pull_request_id, q.reviewer_id) q.* from me
    join public.employees past on past.person_id = me.person_id
    join public.review_requests q on q.requester_id = past.id
    where q.email_status <> 'failed' order by q.pull_request_id, q.reviewer_id, q.requested_at desc
  ), mine as (
    select q.pull_request_id, max(q.requested_at) as last_asked,
      jsonb_agg(jsonb_build_object('name', e.full_name, 'requested_at', q.requested_at, 'email_status', q.email_status,
        'state', v.state, 'reviewed_at', v.submitted_at) order by lower(e.full_name)) as reviewers
    from asked q join public.employees e on e.id = q.reviewer_id
    -- Their latest decision since they were asked. A comment counts only when there is no decision.
    left join lateral (
      select r.state, r.submitted_at from public.pr_reviews r
      where r.pull_request_id = q.pull_request_id and r.reviewer_id = private.github_id_of(q.reviewer_id) and r.submitted_at >= q.requested_at
      order by r.state = 'commented', r.submitted_at desc limit 1) as v on true
    group by q.pull_request_id
  )
  select jsonb_build_object(
    'connected', me.github_id is not null, 'timezone', me.timezone,
    'waiting', coalesce((
      select jsonb_agg(jsonb_build_object('repo', p.full_name, 'number', p.number, 'title', p.title, 'url', p.url,
        'from', e.full_name, 'since', w.since) order by w.since, p.number)
      from private.waiting_requests(me.project_id) w join pulls p on p.id = w.pull_request_id
      join public.employees e on e.id = w.requester_id where w.reviewer_id = me.id), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object('repo', p.full_name, 'number', p.number, 'title', p.title, 'url', p.url, 'state', p.state,
        'merged_at', p.merged_at, 'merged_by', case when p.state = 'merged' then coalesce(
          (select e.full_name from public.github_accounts g join public.employees e on e.id = g.employee_id
           where g.github_user_id = p.merged_by_id and e.project_id = me.project_id), p.merged_by_login) end,
        'reviewers', m.reviewers) order by m.last_asked desc, p.number desc)
      from (select * from mine order by last_asked desc limit 50) as m join pulls p on p.id = m.pull_request_id), '[]'::jsonb),
    'given', (select count(*) from pulls p join public.pr_reviews v on v.pull_request_id = p.id
      where v.reviewer_id = me.github_id and v.reviewer_id is distinct from p.author_id and v.submitted_at >= me.starts),
    'received', (select count(*) from pulls p join public.pr_reviews v on v.pull_request_id = p.id
      where p.author_id = me.github_id and v.reviewer_id is distinct from p.author_id and v.submitted_at >= me.starts),
    'merged', (select count(*) from pulls p where p.author_id = me.github_id and p.merged_at >= me.starts))
  from me
$$;

create or replace function public.project_reviews(p_project_id uuid, p_period text, p_from date default null, p_to date default null)
returns jsonb
language sql stable set search_path = ''
as $$
  with project as (
    select p.id, p.timezone, private.project_today(p.id) as today, p.start_date
    from public.projects p where p.id = p_project_id and private.can_view_project(p.id)
  ), dates as (
    select p.*, case when p_period = '30-days' then today - 29 else r.from_date end as from_date,
      case when p_period = '30-days' then today else r.to_date end as to_date
    from project p cross join lateral private.report_period(p_period, p_from, p_to, p.today, p.start_date) as r
  ), range as (
    select *, coalesce(from_date::timestamp at time zone timezone, '-infinity') as starts,
      coalesce((to_date + 1)::timestamp at time zone timezone, 'infinity') as ends from dates
  ), pulls as materialized (
    select p.*, r.full_name from project
    join public.project_repositories r on r.project_id = project.id
    join public.pull_requests p on p.repo = lower(r.full_name)
  ), reviews as materialized (
    select v.*, p.author_id, p.author_login from pulls p join public.pr_reviews v on v.pull_request_id = p.id
    where v.reviewer_id is distinct from p.author_id
  ), reviewed as (
    select pull_request_id, min(submitted_at) as first_at from reviews group by 1
  ), activity as (
    select author_id as github_id, author_login as login, 'opened' as kind, count(*) as total
    from pulls, range where created_at >= starts and created_at < ends group by 1, 2
    union all
    select author_id, author_login, 'merged', count(*) from pulls, range where merged_at >= starts and merged_at < ends group by 1, 2
    union all
    select reviewer_id, reviewer_login, state, count(*)
    from reviews, range where submitted_at >= starts and submitted_at < ends group by 1, 2, 3
  ), waiting as materialized (
    select w.* from project cross join lateral private.waiting_requests(project.id) as w
  ), answered as (
    select q.reviewer_id, v.first_at, min(q.requested_at) as since
    from project join public.review_requests q on q.project_id = project.id and q.email_status <> 'failed'
    cross join lateral (select min(submitted_at) as first_at from reviews r
      where r.pull_request_id = q.pull_request_id and r.reviewer_id = private.github_id_of(q.reviewer_id) and r.submitted_at >= q.requested_at) as v
    cross join range where v.first_at >= starts and v.first_at < ends
    group by q.reviewer_id, q.pull_request_id, v.first_at
  )
  select jsonb_build_object(
    'from', range.from_date, 'to', range.to_date,
    'opened', (select count(*) from pulls where created_at >= starts and created_at < ends),
    'merged', (select count(*) from pulls where merged_at >= starts and merged_at < ends),
    'first_review_seconds', (
      select percentile_cont(0.5) within group (order by extract(epoch from r.first_at - p.created_at))
      from pulls p join reviewed r on r.pull_request_id = p.id where r.first_at >= starts and r.first_at < ends),
    'merge_seconds', (
      select percentile_cont(0.5) within group (order by extract(epoch from merged_at - created_at))
      from pulls where merged_at >= starts and merged_at < ends),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name, 'archived', e.status = 'archived', 'moved', e.moved_to is not null,
        -- Someone who came back has two records here. The newer one gets the figures.
        'github_id', case when not exists (select 1 from public.employees again
          where again.person_id = e.person_id and again.project_id = e.project_id and again.created_at > e.created_at)
          then private.github_id_of(e.id) end,
        'waiting', (select count(*) from waiting w where w.reviewer_id = e.id),
        'response_seconds', (select percentile_cont(0.5) within group (order by extract(epoch from a.first_at - a.since))
          from answered a where a.reviewer_id = e.id)))
      from public.employees e where e.project_id = range.id), '[]'::jsonb),
    'activity', coalesce((select jsonb_agg(to_jsonb(a)) from activity a), '[]'::jsonb),
    'pairs', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select author_id, author_login, reviewer_id, reviewer_login, count(*) as total
      from reviews where submitted_at >= starts and submitted_at < ends group by 1, 2, 3, 4) as x), '[]'::jsonb),
    'merged_by', coalesce((select jsonb_agg(to_jsonb(x)) from (
      select merged_by_id as github_id, coalesce(merged_by_login, 'ghost') as login, count(*) as total,
        count(*) filter (where not exists (select 1 from reviews r
          where r.pull_request_id = p.id and r.state = 'approved' and r.submitted_at <= p.merged_at)) as unapproved
      from pulls p where merged_at >= starts and merged_at < ends group by 1, 2) as x), '[]'::jsonb),
    -- Waiting since someone was asked, or since it was opened when nobody has looked at it.
    'stale', coalesce((select jsonb_agg(to_jsonb(x) order by x.since, x.number) from (
      select p.full_name as repo, p.number, p.title, p.url, p.author_id, p.author_login, w.since
      from pulls p cross join lateral (
        select coalesce((select min(since) from waiting where pull_request_id = p.id),
          case when not p.draft and not exists (select 1 from reviewed r where r.pull_request_id = p.id) then p.created_at end) as since) as w
      where p.state = 'open' and w.since < now() - interval '2 days') as x), '[]'::jsonb))
  from range
$$;

create or replace function public.project_pull_requests(p_project_id uuid, p_period text, p_from date default null, p_to date default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with project as (
    select p.id, p.timezone, private.project_today(p.id) as today, p.start_date
    from public.projects p where p.id = p_project_id and private.can_view_project(p.id)
  ), dates as (
    select p.*, case when p_period = '30-days' then today - 29 else r.from_date end as from_date,
      case when p_period = '30-days' then today else r.to_date end as to_date
    from project p cross join lateral private.report_period(p_period, p_from, p_to, p.today, p.start_date) as r
  ), range as (
    select *, coalesce(from_date::timestamp at time zone timezone, '-infinity') as starts,
      coalesce((to_date + 1)::timestamp at time zone timezone, 'infinity') as ends from dates
  ), pulls as (
    select p.*, r.full_name, v.reviews, v.times as review_times, q.requests, q.times as request_times
    from range
    join public.project_repositories r on r.project_id = range.id
    join public.pull_requests p on p.repo = lower(r.full_name)
    cross join lateral (
      select array_agg(all_reviews.submitted_at) as times,
        coalesce(jsonb_agg(jsonb_build_object('github_id', reviewer_id, 'login', reviewer_login, 'state', state, 'submitted_at', submitted_at)
          order by submitted_at) filter (where place = 1), '[]'::jsonb) as reviews
      from (
        -- Each reviewer's latest decision. A comment counts only when there is no decision.
        select x.*, row_number() over (partition by x.reviewer_id, x.reviewer_login order by x.state = 'commented', x.submitted_at desc) as place
        from public.pr_reviews x where x.pull_request_id = p.id and x.reviewer_id is distinct from p.author_id
      ) as all_reviews
    ) as v
    cross join lateral (
      select array_agg(all_requests.requested_at) as times,
        coalesce(jsonb_agg(jsonb_build_object('employee_id', reviewer_id, 'requested_at', requested_at, 'email_status', email_status)
          order by requested_at) filter (where place = 1), '[]'::jsonb) as requests
      from (
        select x.*, row_number() over (partition by x.reviewer_id order by x.requested_at desc) as place
        from public.review_requests x where x.pull_request_id = p.id and x.project_id = range.id
      ) as all_requests
    ) as q
  ), moments as (
    select pulls.id, max(m.at) as activity_at, bool_or(m.at >= range.starts and m.at < range.ends) as in_period
    from pulls cross join range cross join lateral unnest(
      array[pulls.created_at, pulls.merged_at, pulls.closed_at, pulls.updated_at] || pulls.review_times || pulls.request_times) as m (at)
    group by pulls.id
  )
  select jsonb_build_object('from', range.from_date, 'to', range.to_date, 'timezone', range.timezone,
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.full_name, 'archived', e.status = 'archived', 'moved', e.moved_to is not null,
        'github_id', case when not exists (select 1 from public.employees again
          where again.person_id = e.person_id and again.project_id = e.project_id and again.created_at > e.created_at)
          then private.github_id_of(e.id) end))
      from public.employees e where e.project_id = range.id), '[]'::jsonb),
    'pulls', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'repo', p.full_name, 'number', p.number, 'title', p.title, 'url', p.url,
        'author_id', p.author_id, 'author_login', p.author_login, 'state', p.state, 'draft', p.draft, 'created_at', p.created_at,
        'merged_at', p.merged_at, 'merged_by_id', p.merged_by_id, 'merged_by_login', p.merged_by_login,
        'merged_in_period', coalesce(p.merged_at >= range.starts and p.merged_at < range.ends, false),
        'activity_at', m.activity_at, 'reviews', p.reviews, 'requests', p.requests) order by m.activity_at desc, p.id)
      from pulls p join moments m on m.id = p.id where m.in_period), '[]'::jsonb))
  from range
$$;
