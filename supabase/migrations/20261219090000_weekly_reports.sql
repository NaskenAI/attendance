-- Weekly reports: one for each employee and week, Monday to Sunday.

-- Project settings -----------------------------------------------------------

alter table public.projects
  add column weekly_reports boolean not null default true,
  -- The day a report is due, in the week after the one it covers. 1 is Monday.
  add column report_due_weekday smallint not null default 1 check (report_due_weekday between 1 and 7),
  -- The day reports were last turned on. Only full weeks from then are required,
  -- so turning them on never makes past weeks count as missing.
  add column reports_from date;
update public.projects set reports_from = (now() at time zone timezone)::date;
-- The trigger below replaces the default with today in the project's timezone.
alter table public.projects alter column reports_from set not null, alter column reports_from set default current_date;
grant insert (weekly_reports, report_due_weekday), update (weekly_reports, report_due_weekday)
  on public.projects to authenticated;

create function private.start_weekly_reports() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or (new.weekly_reports and not new.archived and (old.archived or not old.weekly_reports)) then
    new.reports_from := (now() at time zone new.timezone)::date;
  end if;
  return new;
end
$$;
create trigger start_weekly_reports before insert or update of weekly_reports, archived on public.projects
  for each row execute function private.start_weekly_reports();

-- The same as before, with the two settings added.
drop function public.save_project(text, text, integer, smallint[], time, text, date, uuid);
create function public.save_project(
  p_name text, p_timezone text, p_threshold integer, p_weekdays smallint[],
  p_start_time time default null, p_description text default null, p_start_date date default null,
  p_id uuid default null, p_weekly_reports boolean default true, p_report_due_weekday smallint default 1
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  saved uuid;
begin
  if not private.is_admin() then
    raise exception 'only an admin can save a project' using errcode = '42501';
  end if;
  if p_id is null then
    insert into public.projects (name, description, timezone, start_date, low_attendance_threshold,
      weekly_reports, report_due_weekday)
    values (p_name, p_description, p_timezone, p_start_date, p_threshold, p_weekly_reports, p_report_due_weekday)
    returning id into saved;
  else
    update public.projects set name = p_name, description = p_description, timezone = p_timezone,
      start_date = p_start_date, low_attendance_threshold = p_threshold,
      weekly_reports = p_weekly_reports, report_due_weekday = p_report_due_weekday
    where id = p_id returning id into saved;
  end if;
  if saved is not null then
    perform private.set_schedule(saved, p_weekdays, p_start_time);
  end if;
  return saved;
end
$$;

-- Reports --------------------------------------------------------------------

create type public.report_status as enum ('draft', 'submitted', 'reopened');
create table public.weekly_reports (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  done text not null default '' check (char_length(done) <= 5000),
  next_steps text not null default '' check (char_length(next_steps) <= 5000),
  blockers text not null default '' check (char_length(blockers) <= 5000),
  status public.report_status not null default 'draft',
  -- Both are fixed by the first submit. Later changes to the project, or an
  -- admin reopening the report, cannot make it late.
  due_on date,
  late boolean,
  submitted_at timestamptz,
  reopened_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, week_start),
  check (status = 'draft' or (btrim(done) <> '' and due_on is not null and late is not null and submitted_at is not null))
);
alter table public.weekly_reports enable row level security;
revoke all on public.weekly_reports from anon, authenticated;

-- Read only. Reports change through the functions below.
grant select on public.weekly_reports to authenticated;
create policy "employees read own reports" on public.weekly_reports for select to authenticated
  using (employee_id = (select private.my_employee_id()));
-- A draft is private to its author until it is submitted.
create policy "admins read submitted reports" on public.weekly_reports for select to authenticated
  using (status <> 'draft' and (select private.is_admin()));

create function private.week_of(p_date date) returns date
language sql immutable set search_path = ''
as $$ select date_trunc('week', p_date::timestamp)::date $$;

-- Every week up to this one for a project's employees, or for one of them, and
-- what became of it. A week is required when the person was active, and reports
-- were on, for all of it. The week someone joins or leaves is optional.
create function private.report_weeks(p_project_id uuid, p_employee_id uuid default null)
returns table (employee_id uuid, week_start date, due_on date, status text, report_id uuid, late boolean)
language sql stable set search_path = ''
as $$
  with people as (
    select e.id, clock.today, p.report_due_weekday,
      (e.archived_at at time zone p.timezone)::date as left_on,
      case when p.weekly_reports and not p.archived then greatest(e.start_date, p.reports_from) end as begins
    from public.projects p
    join public.employees e on e.project_id = p.id
    cross join lateral (select (now() at time zone p.timezone)::date as today) as clock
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
      when person.today > due.due_on then 'missing'
      else 'due'
    end, r.id, r.late
  from weeks w
  join people person on person.id = w.id
  left join public.weekly_reports r on r.employee_id = w.id and r.week_start = w.week_start
  cross join lateral (select coalesce(r.due_on, w.week_start + 6 + person.report_due_weekday) as due_on) as due
$$;

-- The caller's own weeks, newest first.
create function public.my_report_weeks()
returns table (week_start date, due_on date, status text, report_id uuid, late boolean)
language sql stable security definer set search_path = ''
as $$
  select w.week_start, w.due_on, w.status, w.report_id, w.late
  from public.employees e cross join lateral private.report_weeks(e.project_id, e.id) as w
  where e.id = private.my_employee_id()
  order by w.week_start desc
$$;

-- Saves the caller's report for a week, and submits it when asked. A submitted
-- report is locked until an admin reopens it.
create function public.save_my_report(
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
  select * into me from public.employees where id = private.my_employee_id() for update;
  if not found then
    raise exception 'only an employee can write a report' using errcode = '42501';
  end if;
  select w.due_on into due from private.report_weeks(me.project_id, me.id) as w where w.week_start = p_week_start;
  if due is null then
    raise exception 'there is no report for this week' using errcode = '22023';
  end if;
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

create function public.reopen_report(p_report_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  report public.weekly_reports;
begin
  if not private.is_admin() then
    raise exception 'only an admin can reopen a report' using errcode = '42501';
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

-- A grid of employees by weeks for one project, or for each of them. It says
-- that a draft exists, but never what is in it. Null when the caller is not an admin.
create function public.weekly_report_grid(
  p_project_id uuid default null, p_period text default 'all', p_from date default null, p_to date default null
) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with scope as (
    select p.id, p.name, p.archived, p.weekly_reports, period.*
    from public.projects p
    cross join lateral private.report_period(
      p_period, p_from, p_to, (now() at time zone p.timezone)::date, p.start_date) as period
    where p_project_id is null or p.id = p_project_id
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

revoke execute on function
  private.week_of(date), private.report_weeks(uuid, uuid),
  public.save_project(text, text, integer, smallint[], time, text, date, uuid, boolean, smallint),
  public.my_report_weeks(), public.save_my_report(date, text, text, text, boolean),
  public.reopen_report(uuid), public.weekly_report_grid(uuid, text, date, date)
  from public, anon;
grant execute on function
  public.save_project(text, text, integer, smallint[], time, text, date, uuid, boolean, smallint),
  public.my_report_weeks(), public.save_my_report(date, text, text, text, boolean),
  public.reopen_report(uuid), public.weekly_report_grid(uuid, text, date, date)
  to authenticated;
