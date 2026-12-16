-- Reports. One function produces every figure from the same set of rows, so
-- the meeting, weekly, monthly, employee and register views always agree.

create function private.attendance_percent(p_attended bigint, p_expected bigint) returns numeric
language sql immutable set search_path = ''
as $$ select round(100.0 * p_attended / nullif(p_expected, 0), 1) $$;

-- Turns a named period into inclusive dates. Null means no limit. p_today must
-- be today in the project's timezone. date_trunc weeks start on Monday.
create function private.report_period(
  p_period text, p_from date, p_to date, p_today date, p_start_date date,
  out from_date date, out to_date date
)
language sql immutable set search_path = ''
as $$
  select
    case p_period
      when 'this-week' then week
      when 'last-week' then week - 7
      when 'this-month' then month
      when 'last-month' then (month - interval '1 month')::date
      when 'project-start' then p_start_date
      when 'custom' then p_from
    end,
    case p_period
      when 'this-week' then week + 6
      when 'last-week' then week - 1
      when 'this-month' then (month + interval '1 month')::date - 1
      when 'last-month' then month - 1
      when 'custom' then p_to
    end
  from (select date_trunc('week', p_today::timestamp)::date as week,
    date_trunc('month', p_today::timestamp)::date as month) as starts
$$;

-- With no project, reports on all of them, each in its own timezone and, for
-- "project-start", from its own start date. With p_employee_id, only that
-- employee is counted. Meetings after today are left out, because nobody has
-- missed them yet. Returns null when the caller is not an admin or the project
-- does not exist. Only meetings that were held count for employees. Cancelled
-- and unrecorded dates are counted apart. It runs with the caller's rights, so Row Level Security
-- applies as well.
create function public.attendance_report(
  p_project_id uuid default null, p_period text default 'all',
  p_from date default null, p_to date default null, p_employee_id uuid default null,
  p_include_notes boolean default false
) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with scope as (
    select p.id, p.name, p.timezone, p.archived, p.low_attendance_threshold as threshold, today, period.*
    from public.projects p
    cross join lateral (select (now() at time zone p.timezone)::date as today) as clock
    cross join lateral private.report_period(p_period, p_from, p_to, today, p.start_date) as period
    where (p_project_id is null or p.id = p_project_id) and private.is_admin()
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
    join public.employees e on e.project_id = h.project_id and (p_employee_id is null or e.id = p_employee_id)
    left join public.attendance a on a.meeting_id = h.id and a.employee_id = e.id
    where a.employee_id is not null
      or private.was_active_on(e.created_at, e.archived_at, h.meeting_date, h.timezone)
  ),
  meeting_totals as (
    select h.*, count(x.employee) as expected, count(*) filter (where x.attended) as attended
    from held h left join expected x on x.position = h.position
    group by h.id, h.project_id, h.meeting_date, h.start_time, h.name, h.notes, h.project_name, h.timezone, h.position
  ),
  -- Scheduled dates up to today. Today counts once its meeting is started or cancelled.
  slots as (
    select s.id as project_id, s.name as project_name, d.day, d.start_time, d.status, m.cancel_reason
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
    select e.id, e.full_name, e.employee_id, e.status, s.name as project_name, s.threshold,
      coalesce(t.expected, 0) as expected, coalesce(t.attended, 0) as attended,
      private.attendance_percent(t.attended, t.expected) as percent,
      coalesce(t.attended_at, '[]'::jsonb) as attended_at, coalesce(t.missed_at, '[]'::jsonb) as missed_at
    from scope s
    join public.employees e on e.project_id = s.id and (p_employee_id is null or e.id = p_employee_id)
    left join employee_totals t on t.employee = e.id
    -- Archived people and projects appear only in periods that count for them.
    where t.expected > 0 or p_employee_id is not null
      or (e.status = 'active' and (not s.archived or p_project_id is not null))
  )
  select jsonb_build_object(
    'project', (select jsonb_build_object('id', id, 'name', name, 'threshold', threshold)
      from scope where p_project_id is not null),
    'from', (select min(from_date) from scope where p_project_id is not null or p_period <> 'project-start'),
    'to', (select max(to_date) from scope),
    'figures', coalesce((select list -> 0 from tally_lists where unit = 'all'), jsonb_build_object(
        'scheduled', 0, 'held', 0, 'cancelled', 0, 'not_recorded', 0, 'expected', 0, 'attended', 0,
        'average_attended', null, 'percent', null))
      || jsonb_build_object('low', (select count(*) from employee_rows where percent < threshold)),
    'meetings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'project_name', project_name, 'meeting_date', meeting_date,
        'start_time', to_char(start_time, 'HH24:MI'), 'name', name, 'expected', expected, 'attended', attended,
        'percent', private.attendance_percent(attended, expected),
        'notes', case when p_include_notes then notes end) order by position)
      from meeting_totals), '[]'::jsonb),
    'gaps', coalesce((
      select jsonb_agg(jsonb_build_object(
        'project_name', project_name, 'meeting_date', day, 'start_time', to_char(start_time, 'HH24:MI'),
        'status', status, 'cancel_reason', cancel_reason) order by day, start_time, project_name)
      from slots where status <> 'held'), '[]'::jsonb),
    'weeks', coalesce((select list from tally_lists where unit = 'week'), '[]'::jsonb),
    'months', coalesce((select list from tally_lists where unit = 'month'), '[]'::jsonb),
    'projects', coalesce((select list from tally_lists where unit = 'project'), '[]'::jsonb),
    'employees', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', id, 'full_name', full_name, 'employee_id', employee_id, 'project_name', project_name,
        'archived', status = 'archived', 'expected', expected, 'attended', attended, 'missed', expected - attended,
        'percent', percent, 'low', coalesce(percent < threshold, false), 'threshold', threshold,
        'attended_at', attended_at, 'missed_at', missed_at))
      from employee_rows), '[]'::jsonb))
  where private.is_admin() and (p_project_id is null or exists (select 1 from scope))
$$;

revoke execute on function
  private.attendance_percent(bigint, bigint),
  private.report_period(text, date, date, date, date),
  public.attendance_report(uuid, text, date, date, uuid, boolean)
  from public, anon;
grant execute on function
  private.attendance_percent(bigint, bigint),
  private.report_period(text, date, date, date, date),
  public.attendance_report(uuid, text, date, date, uuid, boolean)
  to authenticated;
