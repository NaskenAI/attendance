-- Tech leads can be given View on other projects, by the Owner only.
--
-- A tech lead is an employee with a level on the project they work on. The Owner can
-- now also give them View, never Edit, on other projects. There they see what a
-- manager with View sees, except anything personal about that project's people:
-- names only, no email, phone, notes or employee ID, and no Email tab. They change
-- nothing there, and Work and Knowledge stay with each project's own team.
--
-- The extra access ends with their tech lead level: when the Owner removes it, when
-- they move project, and when they leave. Its rows are then removed, and the audit
-- log records each one, as it does any change of access.

-- Levels --------------------------------------------------------------------------

-- What someone may do in a project through their own role: as a manager, or as the
-- tech lead of the project they work on. The extra View is added in project_level.
create function private.member_level(p_profile_id uuid, p_project_id uuid) returns public.access_level
language sql stable security definer set search_path = ''
as $$
  select case p.role
    when 'super_admin' then 'manage'::public.access_level
    when 'admin' then (select a.level from public.project_access a
      where a.profile_id = p.id and a.project_id = p_project_id and (p.left_on is null or p.left_on >= private.org_today()))
    when 'employee' then (select a.level from public.project_access a
      join public.employees e on e.profile_id = a.profile_id and e.project_id = a.project_id and e.status = 'active'
        and (e.left_on is null or e.left_on >= private.project_today(e.project_id))
      where a.profile_id = p.id and a.project_id = p_project_id)
  end
  from public.profiles p where p.id = p_profile_id
$$;

-- Whether someone is a tech lead now: a level on the project they work on, before their last day.
create function private.leads_now(p_profile_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.project_access a
    join public.employees e on e.profile_id = a.profile_id and e.project_id = a.project_id and e.status = 'active'
      and (e.left_on is null or e.left_on >= private.project_today(e.project_id))
    join public.profiles p on p.id = a.profile_id and p.role = 'employee'
    where a.profile_id = p_profile_id)
$$;

-- The one check, as before, and a tech lead's View on other projects. Never more than
-- View there, whatever the row says, and only while they lead their own project.
-- A tech lead's extra View on a project that isn't theirs: never more than View, and
-- only while they lead their own project.
create function private.guest_level(p_profile_id uuid, p_project_id uuid) returns public.access_level
language sql stable security definer set search_path = ''
as $$
  select 'view'::public.access_level from public.project_access g
  where g.profile_id = p_profile_id and g.project_id = p_project_id and g.level = 'view' and private.leads_now(p_profile_id)
$$;
revoke execute on function private.guest_level(uuid, uuid) from public, anon, authenticated;

-- As before, with the extra View for employees. Kept short: every rule asks this once
-- per project, and Postgres plans the whole body on each call.
create or replace function private.project_level(p_profile_id uuid, p_project_id uuid) returns public.access_level
language sql stable security definer set search_path = ''
as $$
  select case p.role
    when 'super_admin' then 'manage'::public.access_level
    when 'admin' then (select a.level from public.project_access a
      where a.profile_id = p.id and a.project_id = p_project_id and (p.left_on is null or p.left_on >= private.org_today()))
    when 'employee' then coalesce((select a.level from public.project_access a
      join public.employees e on e.profile_id = a.profile_id and e.project_id = a.project_id and e.status = 'active'
        and (e.left_on is null or e.left_on >= private.project_today(e.project_id))
      where a.profile_id = p.id and a.project_id = p_project_id), private.guest_level(p.id, p_project_id))
  end
  from public.profiles p where p.id = p_profile_id
$$;

-- True where the viewer sees a project only through a tech lead's extra View.
create function private.is_guest_project(p_project_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.member_level(auth.uid(), p_project_id) is null and private.project_level(auth.uid(), p_project_id) is not null
$$;

-- The projects whose people the viewer may know about: every one they can see, except
-- where they see it only as a tech lead's extra View.
create function private.people_projects() returns setof uuid
language sql stable security definer set search_path = ''
as $$ select id from public.projects where private.member_level(auth.uid(), id) is not null $$;

revoke execute on function private.member_level(uuid, uuid), private.leads_now(uuid), private.is_guest_project(uuid),
  private.people_projects() from public, anon;
revoke execute on function private.member_level(uuid, uuid), private.leads_now(uuid) from authenticated;
grant execute on function private.is_guest_project(uuid), private.people_projects() to authenticated;

-- What it shows ---------------------------------------------------------------------

-- Names only: people's rows, with their email, phone, notes and employee ID, only where
-- the viewer has their own level. Elsewhere names come from the functions below.
drop policy "admins read their projects' employees" on public.employees;
create policy "admins read their projects' employees" on public.employees for select to authenticated
  using (project_id in (select private.people_projects()));

-- The email log holds addresses.
drop policy "admins read their projects' email log" on public.email_log;
create policy "admins read their projects' email log" on public.email_log for select to authenticated
  using (project_id in (select private.people_projects()));

-- Work and Knowledge belong to each project's own team, and taking part in them is a
-- change: the extra View doesn't count for them, for logging time, or for the team.

create or replace function private.works_on(p_project_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.member_level(auth.uid(), p_project_id) is not null
    or exists (select 1 from public.employees e where e.id = private.my_employee_id() and e.project_id = p_project_id)
$function$;

create or replace function private.is_assignable(p_profile_id uuid, p_project_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.profiles p where p.id = p_profile_id and p.role = 'super_admin')
    or private.member_level(p_profile_id, p_project_id) is not null
    or exists (
      select 1 from public.employees e join public.profiles p on p.id = e.profile_id
      where e.profile_id = p_profile_id and e.project_id = p_project_id and p.role = 'employee' and e.status = 'active'
        and e.moved_to is null and (e.left_on is null or e.left_on >= private.project_today(e.project_id)))
$function$;

create or replace function private.publishes_knowledge(p_project_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select case when p_project_id is null then private.is_admin() else private.member_level(auth.uid(), p_project_id) is not null end $function$;

create or replace function private.reads_knowledge(p_project_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when p_project_id is null then private.is_member()
    else private.member_level(auth.uid(), p_project_id) is not null
      or exists (select 1 from public.employees e where e.id = private.my_employee_id() and e.project_id = p_project_id)
  end
$function$;

create or replace function private.check_time_target(p_project_id uuid, p_label_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if num_nonnulls(p_project_id, p_label_id) <> 1 then
    raise exception 'choose a project or a label' using errcode = '22023';
  end if;
  if p_label_id is not null and not exists (
      select 1 from public.time_labels where id = p_label_id and profile_id = auth.uid() and not archived)
    or p_project_id is not null and not exists (
      select 1 from public.projects where id = p_project_id and not archived
        and (id = private.my_project_id() or private.member_level(auth.uid(), id) is not null))
  then
    raise exception 'you cannot track time on this' using errcode = '42501';
  end if;
end
$function$;

create or replace function private.is_in_team_of(p_profile_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1 from public.employees e
    where e.profile_id = p_profile_id and e.status = 'active'
      and (e.project_id = private.my_project_id() or private.member_level(auth.uid(), e.project_id) is not null))
$function$;


-- Reports, registers and meetings: these read people's rows, which a tech lead can't on
-- another project, so they now run as their owner and check access themselves. Each
-- leaves out the employee ID where the viewer sees the project only through extra View.

-- The attendance report, for the viewer's projects only when p_viewer_only. Before, the
-- rules on each table did this for people who ask directly; the other callers are the
-- employee's own and the leaver summary, which check for themselves.
drop function private.attendance_report(uuid, text, date, date, uuid, boolean);

CREATE FUNCTION private.attendance_report(p_project_id uuid DEFAULT NULL::uuid, p_period text DEFAULT 'all'::text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_employee_id uuid DEFAULT NULL::uuid, p_include_notes boolean DEFAULT false, p_viewer_only boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with scope as (
    select p.id, p.name, p.timezone, p.archived, p.low_attendance_threshold as threshold, today, period.*
    from public.projects p
    cross join lateral (select (now() at time zone p.timezone)::date as today) as clock
    cross join lateral private.report_period(p_period, p_from, p_to, today, p.start_date) as period
    where (p_project_id is null or p.id = p_project_id) and (not p_viewer_only or private.can_view_project(p.id))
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
    select e.id, e.full_name, case when private.is_guest_project(s.id) then null else e.employee_id end as employee_id, e.status, e.moved_to, s.name as project_name, s.threshold,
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
$function$;
revoke execute on function private.attendance_report(uuid, text, date, date, uuid, boolean, boolean) from public, anon, authenticated;

create or replace function public.attendance_report(p_project_id uuid DEFAULT NULL::uuid, p_period text DEFAULT 'all'::text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_employee_id uuid DEFAULT NULL::uuid, p_include_notes boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.attendance_report(p_project_id, p_period, p_from, p_to, p_employee_id, p_include_notes, true)
  where private.sees_projects()
$function$;

create or replace function private.meeting_register(p_project_id uuid, p_employee_id uuid, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
      select jsonb_agg(jsonb_build_object('id', e.id, 'full_name', e.full_name, 'employee_id', case when private.is_guest_project(p_project_id) then null else e.employee_id end,
        'archived', e.status = 'archived', 'moved', e.moved_to is not null, 'marks', coalesce(t.marks, '[]'::jsonb),
        'attended', coalesce(t.attended, 0), 'expected', coalesce(t.expected, 0),
        'percent', private.attendance_percent(t.attended, t.expected),
        'low', coalesce(private.attendance_percent(t.attended, t.expected) < p.low_attendance_threshold, false)))
      from public.employees e left join totals t on t.employee = e.id
      where e.project_id = p.id and (p_employee_id is null or e.id = p_employee_id)
        and (e.status = 'active' or t.expected > 0)), '[]'::jsonb))
  from public.projects p where p.id = p_project_id
$function$;

create or replace function public.weekly_report_grid(p_project_id uuid DEFAULT NULL::uuid, p_period text DEFAULT 'all'::text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
          'employee_id', case when private.is_guest_project(s.id) then null else e.employee_id end, 'archived', e.status = 'archived', 'moved', e.moved_to is not null, 'weeks', e.weeks))
          from people e where e.project_id = s.id)
      ) order by s.name, s.id)
      from scope s where exists (select 1 from people e where e.project_id = s.id)), '[]'::jsonb))
  where private.sees_projects()
$function$;

create or replace function public.meeting_checklist(p_meeting_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'id', m.id,
    'project_id', p.id,
    'project_name', p.name,
    'meeting_date', m.meeting_date,
    'start_time', to_char(m.start_time, 'HH24:MI'),
    'name', m.name,
    'status', m.status,
    'cancel_reason', m.cancel_reason,
    'finished', m.finished_at is not null,
    'notes', coalesce(m.notes, ''),
    'notes_version', m.notes_version,
    'employees', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'full_name', e.full_name, 'employee_id', case when private.is_guest_project(p.id) then null else e.employee_id end, 'attended', a.employee_id is not null))
      from public.employees e
      left join public.attendance a on a.meeting_id = m.id and a.employee_id = e.id
      where e.project_id = p.id
        and (a.employee_id is not null or private.was_active_on(e.start_date, e.archived_at, m.meeting_date, p.timezone))
    ), '[]'::jsonb))
  from public.meetings m
  join public.projects p on p.id = m.project_id
  where m.id = p_meeting_id and private.can_view_project(m.project_id)
$function$;

create or replace function public.project_meetings(p_project_id uuid, p_limit integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with listed as (
    select m.id, m.meeting_date as day, m.start_time, m.name, m.status::text, m.cancel_reason,
      m.finished_at is not null as finished,
      -- The start of the notes, on one line.
      nullif(left(btrim(regexp_replace(left(m.notes, 1000), '\s+', ' ', 'g')), 140), '') as notes_preview
    from public.meetings m where m.project_id = p_project_id and private.can_view_project(p_project_id)
    union all
    select null, d.day, d.start_time, private.meeting_name(d.day, d.start_time), d.status, null, false, null
    from private.project_today(p_project_id) as today
    cross join lateral private.schedule_days(p_project_id, null, today, today) as d
    where d.status = 'not_recorded' and private.can_view_project(p_project_id)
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
$function$;

create or replace function public.project_reviews(p_project_id uuid, p_period text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;


-- The names of a project's people, for anyone who can see it: what a tech lead with
-- extra View has in place of the people's rows.
create function public.project_people(p_project_id uuid)
returns table (id uuid, full_name text, status public.employee_status, moved_to uuid, left_on date)
language sql stable security definer set search_path = ''
as $$
  select e.id, e.full_name, e.status, e.moved_to, e.left_on from public.employees e
  where e.project_id = p_project_id and private.can_view_project(p_project_id)
  order by lower(e.full_name), e.id
$$;

-- The project someone works on now. For the viewer's own profile, and for the Owner,
-- who sees which of a tech lead's levels is theirs.
create function public.own_project(p public.profiles) returns uuid
language sql stable security definer set search_path = ''
as $$
  select e.project_id from public.employees e
  where e.profile_id = p.id and e.status = 'active' and p.role = 'employee'
    and (p.id = (select auth.uid()) or private.is_super_admin())
  order by e.created_at desc limit 1
$$;

revoke execute on function public.project_people(uuid), public.own_project(public.profiles) from public, anon;
grant execute on function public.project_people(uuid), public.own_project(public.profiles) to authenticated;

-- Giving it ---------------------------------------------------------------------------

-- The Owner gives a tech lead View on other projects; an employee who doesn't lead gets
-- nothing outside their project, and nobody gets Edit there. Removing is always allowed.

create or replace function public.set_project_access(p_profile_id uuid, p_project_id uuid, p_level access_level DEFAULT NULL::access_level)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    if p_level is not null and p_level <> 'view' then
      raise exception 'a tech lead can only view other projects' using errcode = '22023';
    end if;
    if p_level is not null and not private.leads_now(p_profile_id) then
      raise exception 'only a tech lead can view other projects' using errcode = '22023';
    end if;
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
$function$;


-- Ending it ----------------------------------------------------------------------------

-- When someone's current record moves, is archived (their last day has passed) or loses
-- its account, all of their levels go: the tech lead's and any extra View. An older
-- record changing takes only its own project's level, as before.

create or replace function private.remove_lead_level()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  delete from public.project_access a using public.profiles p
  where a.profile_id = old.profile_id and p.id = a.profile_id and p.role = 'employee'
    and (a.project_id = old.project_id or old.status = 'active');
  return null;
end
$function$;


-- When a tech lead's own level is removed, their extra View goes with it.
create function private.remove_guest_access() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.employees e join public.profiles p on p.id = e.profile_id and p.role = 'employee'
      where e.profile_id = old.profile_id and e.project_id = old.project_id and e.status = 'active') then
    delete from public.project_access where profile_id = old.profile_id and project_id <> old.project_id;
  end if;
  return null;
end
$$;
revoke execute on function private.remove_guest_access() from public, anon, authenticated;

create trigger remove_guest_access after delete on public.project_access
  for each row execute function private.remove_guest_access();

-- A tech lead whose last day has passed, before the daily job archives them, has no
-- level anywhere already: member_level and leads_now both check it.
