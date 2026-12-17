-- What the two start pages show: every project for an admin, and their own for
-- an employee. The figures come from the functions the reports already use.

-- Today's meetings in a project: the scheduled one and any others. 'not_started'
-- has no meeting yet. A meeting moved to another day is not today's.
create function private.meetings_today(p_project_id uuid, p_today date)
returns table (start_time time, status text, meeting_id uuid)
language sql stable set search_path = ''
as $$
  select d.start_time, d.status, null::uuid
  from private.schedule_days(p_project_id, p_today, p_today, p_today) as d where d.status = 'not_started'
  union all
  select m.start_time, case when m.status = 'cancelled' then 'cancelled'
    when m.finished_at is not null then 'done' else 'in_progress' end, m.id
  from public.meetings m where m.project_id = p_project_id and m.meeting_date = p_today
$$;

-- The first scheduled date after today.
create function private.next_meeting(p_project_id uuid, p_today date)
returns table (day date, start_time time)
language sql stable set search_path = ''
as $$
  select d.day, d.start_time from private.scheduled_dates(p_project_id, p_today + 1, p_today + 31) as d
  order by d.day limit 1
$$;

-- One row for each project, or for one of them, and how many people are waiting.
-- Reports are the ones that fall due this week, so they cover last week. A week
-- that has not ended cannot have a missing report. Null when not an admin.
create function public.projects_overview(p_archived boolean default false, p_project_id uuid default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'employee_requests', (select count(*) from public.employee_requests where status = 'open'),
    -- Only the super admin can see or decide these. Someone who has not yet said
    -- what they want, or asked to join as an employee, is not asking to be an admin.
    'admin_requests', (select count(*) from public.profiles p
      where private.is_super_admin() and p.role = 'pending' and p.organisation is not null
        and not exists (select 1 from public.employee_requests r where r.profile_id = p.id and r.status = 'open')),
    'projects', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'timezone', p.timezone,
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
      where case when p_project_id is null then p.archived = p_archived else p.id = p_project_id end), '[]'::jsonb))
  where private.is_admin()
$$;

-- The caller's own project: what it is, when it meets, and how they stand today.
-- Says nothing about anyone else. Null when the caller is not an employee.
create function public.my_project() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'description', p.description, 'day', today,
    'weekdays', coalesce(to_jsonb(schedule.weekdays), '[]'::jsonb),
    'start_time', to_char(schedule.start_time, 'HH24:MI'),
    'today', coalesce((
      select jsonb_agg(jsonb_build_object('start_time', to_char(m.start_time, 'HH24:MI'),
        'status', case when mark.attended then 'attended' when m.status = 'done' then 'missed' else m.status end)
        order by m.start_time)
      from private.meetings_today(p.id, today) as m
      cross join lateral (select exists (select 1 from public.attendance a
        where a.meeting_id = m.meeting_id and a.employee_id = e.id) as attended) as mark
      where mark.attended or private.was_active_on(e.start_date, e.archived_at, today, p.timezone)), '[]'::jsonb),
    'next', (select jsonb_build_object('day', n.day, 'start_time', to_char(n.start_time, 'HH24:MI'))
      from private.next_meeting(p.id, today) as n))
  from public.employees e
  join public.projects p on p.id = e.project_id
  cross join lateral (select (now() at time zone p.timezone)::date as today) as clock
  left join lateral (
    select s.weekdays, s.start_time from public.project_schedules s
    where s.project_id = p.id order by s.effective_from desc limit 1) as schedule on true
  where e.id = private.my_employee_id()
$$;

-- The same as before, with how many were expected and whether it was marked done.
create or replace function public.project_meetings(p_project_id uuid, p_limit integer default null) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with listed as (
    select m.id, m.meeting_date as day, m.start_time, m.name, m.status::text, m.cancel_reason,
      m.finished_at is not null as finished,
      -- The start of the notes, on one line.
      nullif(left(btrim(regexp_replace(left(m.notes, 1000), '\s+', ' ', 'g')), 140), '') as notes_preview
    from public.meetings m where m.project_id = p_project_id
    union all
    select null, d.day, d.start_time, private.meeting_name(d.day, d.start_time), d.status, null, false, null
    from private.project_today(p_project_id) as today
    cross join lateral private.schedule_days(p_project_id, null, today, today) as d
    where d.status = 'not_recorded'
    order by day desc, start_time desc
    limit p_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id, 'meeting_date', l.day, 'start_time', to_char(l.start_time, 'HH24:MI'), 'name', l.name,
    'status', l.status, 'cancel_reason', l.cancel_reason, 'finished', l.finished,
    'attended', (select count(*) from public.attendance a where a.meeting_id = l.id),
    'expected', (select count(*) from public.employees e join public.projects p on p.id = e.project_id
      where e.project_id = p_project_id and (private.was_active_on(e.start_date, e.archived_at, l.day, p.timezone)
        or exists (select 1 from public.attendance a where a.meeting_id = l.id and a.employee_id = e.id))),
    'notes_preview', l.notes_preview
  ) order by l.day desc, l.start_time desc), '[]'::jsonb) from listed l
$$;

-- The latest meetings in a project as a register: each person's mark at each one.
-- A meeting still being recorded today is left out, so nobody is shown as missing
-- it too soon. Rates and who was expected follow the same rules as the reports.
create function private.meeting_register(p_project_id uuid, p_employee_id uuid, p_limit integer) returns jsonb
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
        'archived', e.status = 'archived', 'marks', coalesce(t.marks, '[]'::jsonb),
        'attended', coalesce(t.attended, 0), 'expected', coalesce(t.expected, 0),
        'percent', private.attendance_percent(t.attended, t.expected),
        'low', coalesce(private.attendance_percent(t.attended, t.expected) < p.low_attendance_threshold, false)))
      from public.employees e left join totals t on t.employee = e.id
      where e.project_id = p.id and (p_employee_id is null or e.id = p_employee_id)
        and (e.status = 'active' or t.expected > 0)), '[]'::jsonb))
  from public.projects p where p.id = p_project_id
$$;

-- Null when not an admin.
create function public.project_register(p_project_id uuid, p_limit integer default 12) returns jsonb
language sql stable security definer set search_path = ''
as $$ select private.meeting_register(p_project_id, null, p_limit) where private.is_admin() $$;

-- The caller's own row only. Null when the caller is not an employee.
create function public.my_register() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select private.meeting_register(e.project_id, e.id, 12) from public.employees e where e.id = private.my_employee_id()
$$;

revoke execute on function
  private.meetings_today(uuid, date), private.next_meeting(uuid, date),
  private.meeting_register(uuid, uuid, integer), public.projects_overview(boolean, uuid), public.my_project(),
  public.project_register(uuid, integer), public.my_register()
  from public, anon;
grant execute on function public.projects_overview(boolean, uuid), public.my_project(),
  public.project_register(uuid, integer), public.my_register() to authenticated;
