-- Runs after 20270112090000_tech_lead_views.
-- Time tracking is private to each person.
--
-- Nobody else sees someone's time: not managers, not tech leads, not the Owner. The only
-- exception is work time they share themselves, with the existing sharing setting (off
-- by default): their team, chosen people, or everyone. Breaks are never shared.
--
-- 1. time_entries: the SELECT policy for others drops the viewable_projects() part and
--    keeps only what is shared with the viewer. "People read their own time" stays.
-- 2. private.is_shared: for time, "My project team" is the people on their project, its
--    tech lead included, and no longer managers or tech leads with View from elsewhere.
-- 3. Functions that read other people's time:
--    - public.project_time and public.project_time_entries (Reports > Time, its exports)
--      and public.unlock_time (managers unlocking someone's entry) existed only for
--      managers, and are dropped.
--    - public.report_minutes (the hours on a weekly report): only the viewer's own time,
--      or time shared with them.
--    - public.leaver_summary: no hours any more.
--    - private.timeline_items (the calendar's team day): others' time only when shared.
--    - private.audit_time: the audit log, which the Owner reads, keeps that someone changed
--      their time but no longer when or on which project; earlier entries are cleared alike.
-- 4. The 7-day lock is gone: private.is_time_locked always answers false. Time is private,
--    so nothing needs protecting from later edits, and with unlock_time gone nobody could
--    fix an old entry. The unlocked_until column stays, unused, so no data changes.
-- 5. private.still_waiting and private.is_working are only used inside security-definer
--    functions (my_review_options, request_review, save_pull_requests), never in a policy,
--    so signed-in users no longer call them directly.

drop policy "managers read project time, and others what is shared with them" on public.time_entries;
create policy "people read work time shared with them" on public.time_entries for select to authenticated
  using (kind = 'work' and private.is_shared(profile_id, 'time', sharing, shared_with));

-- "My project team" for time means the people on their project, which includes its tech
-- lead: not managers, and not tech leads who were given View on the project from elsewhere.
-- To-dos and events keep the wider team, which includes whoever has a level on the project.
CREATE OR REPLACE FUNCTION private.is_shared(p_profile_id uuid, p_kind text, p_sharing sharing_level, p_shared_with uuid[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.is_member() and case coalesce(p_sharing, s.sharing, 'private')
    when 'everyone' then true
    when 'team' then case when p_kind = 'time'
      then exists (select 1 from public.employees e where e.profile_id = p_profile_id and e.status = 'active'
        and e.project_id = private.my_project_id())
      else private.is_in_team_of(p_profile_id) end
    when 'people' then auth.uid() = any (case when p_sharing is null then s.shared_with else p_shared_with end)
    else false
  end
  from (select 1) as one
  left join public.sharing_settings s on s.profile_id = p_profile_id and s.kind = p_kind
$function$;

-- Nobody's own time is ever locked. Kept, with its arguments, for the functions that ask.
CREATE OR REPLACE FUNCTION private.is_time_locked(p_ended_at timestamp with time zone, p_unlocked_until timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select false $function$;

drop function public.project_time(date, date, uuid);
drop function public.project_time_entries(date, date, uuid, uuid);
drop function public.unlock_time(uuid);

CREATE OR REPLACE FUNCTION public.report_minutes(p_employee_id uuid, p_week date)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- Their own week, or what they share with the viewer. Breaks never count.
  select coalesce((
    select sum(d.minutes) from public.profiles a
    join public.time_entries e on e.profile_id = a.id and e.project_id = p.id and e.kind = 'work' and e.ended_at is not null
    cross join lateral private.minutes_by_day(e.started_at, e.ended_at, p.timezone) d
    where (a.id = person.profile_id or (person.profile_id is null and a.email = person.email)) and d.day between p_week and p_week + 6
      and (a.id = (select auth.uid()) or private.is_shared(e.profile_id, 'time', e.sharing, e.shared_with))), 0)::integer
  from public.employees person join public.projects p on p.id = person.project_id
  where person.id = p_employee_id and (private.is_own_record(person.id) or private.can_view_project(p.id))
$function$;

CREATE OR REPLACE FUNCTION public.leaver_summary(p_employee_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with person as (
    select e.* from public.employees e
    where e.id = p_employee_id and e.moved_to is null and private.is_admin() and private.can_view_employee(e.id)
  ),
  records as (
    select e.*, p.name as project, p.timezone from public.employees e join public.projects p on p.id = e.project_id
    where e.id in (select private.records_of(id) from person)
  ),
  account as (select profile_id as id from person where profile_id is not null),
  logins as (select g.github_user_id as id from public.github_accounts g where g.employee_id in (select id from records))
  select jsonb_build_object(
    'person', (select jsonb_build_object('id', id, 'name', full_name, 'employee_id', employee_id, 'email', email, 'phone', phone,
      'start_date', start_date, 'last_day', left_on, 'erased', erased_at is not null, 'status', status,
      'github', (select login from public.github_accounts where employee_id in (select id from records) limit 1),
      'note', (select note from public.leaver_notes where employee_id = person.id)) from person),
    'records', coalesce((select jsonb_agg(jsonb_build_object('project_id', r.project_id, 'project', r.project, 'from', r.start_date,
        'to', (r.archived_at at time zone r.timezone)::date, 'moved', r.moved_to is not null,
        'attendance', (select jsonb_build_object('expected', a -> 'figures' -> 'expected', 'attended', a -> 'figures' -> 'attended',
          'percent', a -> 'figures' -> 'percent')
          from (select private.attendance_report(r.project_id, 'all', null, null, r.id) as a) x))
      order by r.start_date, r.created_at) from records r), '[]'),
    'roles', coalesce((select jsonb_agg(jsonb_build_object('action', l.action, 'at', l.created_at, 'project', p.name,
        'level', coalesce(l.after ->> 'level', l.before ->> 'level')) order by l.created_at)
      from public.audit_log l left join public.projects p on p.id = l.related_id
      where l.entity_id in (select id from account union all select id from records)
        and l.action in ('access.granted', 'access.changed', 'access.removed', 'admin.made_employee', 'employee.made_admin', 'employee.moved',
          'employee.left', 'employee.rejoined')), '[]'),
    'weekly_reports', coalesce((select jsonb_agg(jsonb_build_object('project', r.project, 'week_start', w.week_start, 'status', w.status,
        'submitted_at', w.submitted_at, 'late', w.late) order by w.week_start)
      from public.weekly_reports w join records r on r.id = w.employee_id), '[]'),
    'pull_requests', coalesce((select jsonb_agg(jsonb_build_object('repo', p.repo, 'number', p.number, 'title', p.title, 'url', p.url,
        'opened_at', p.created_at, 'merged_at', p.merged_at, 'state', p.state,
        'opened', p.author_id in (select id from logins), 'merged', p.merged_by_id in (select id from logins),
        'reviewed', exists (select 1 from public.pr_reviews v where v.pull_request_id = p.id and v.reviewer_id in (select id from logins)))
        order by p.created_at)
      from public.pull_requests p
      where p.author_id in (select id from logins) or p.merged_by_id in (select id from logins)
        or exists (select 1 from public.pr_reviews v where v.pull_request_id = p.id and v.reviewer_id in (select id from logins))), '[]'),
    'review_requests', coalesce((select jsonb_agg(jsonb_build_object('asked', q.requester_id in (select id from records),
        'asked_to_review', q.reviewer_id in (select id from records), 'requested_at', q.requested_at, 'cancelled_at', q.cancelled_at,
        'repo', p.repo, 'number', p.number) order by q.requested_at)
      from public.review_requests q join public.pull_requests p on p.id = q.pull_request_id
      where q.requester_id in (select id from records) or q.reviewer_id in (select id from records)), '[]'),
    'emails', coalesce((select jsonb_agg(jsonb_build_object('direction', x.direction, 'at', x.happened_at, 'subject', x.subject,
        'project', x.project) order by x.happened_at)
      from (
        -- An email with their record came from them.
        select 'from them' as direction, m.happened_at, m.subject, p.name as project from public.emails m
        join public.email_conversations c on c.id = m.conversation_id left join public.projects p on p.id = c.project_id
        where m.employee_id in (select id from records)
        union all
        select 'to them', m.happened_at, m.subject, p.name from public.email_recipients t join public.emails m on m.id = t.email_id
        join public.email_conversations c on c.id = m.conversation_id left join public.projects p on p.id = c.project_id
        where t.employee_id in (select id from records)
      ) x), '[]'),
    'files', coalesce((select jsonb_agg(jsonb_build_object('project', p.name, 'title', f.title, 'added_at', f.created_at) order by f.created_at)
      from public.project_files f join public.projects p on p.id = f.project_id where f.added_by in (select id from account)), '[]'))
  where exists (select 1 from person)
$function$;

CREATE OR REPLACE FUNCTION private.timeline_items(p_from date, p_to date, p_kinds text[] DEFAULT NULL::text[])
 RETURNS TABLE(kind text, id text, profile_id uuid, project_id uuid, project text, start_at timestamp with time zone, end_at timestamp with time zone, day date, last_day date, note text, title text, status text, link text, location text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with me as (
    select auth.uid() as id, zone, p_from::timestamp at time zone zone as range_start, (p_to + 1)::timestamp at time zone zone as range_end,
      (select e.start_date from public.employees e where e.id = private.my_employee_id()) as joined
    from (select private.my_zone() as zone) as z
    where private.is_member() and private.check_time_range(p_from, p_to)
  ),
  viewable as (select private.viewable_projects() as id),
  places as (
    select p.*, p.id in (select id from viewable) as can_view, p.id is not distinct from private.my_project_id() as mine
    from public.projects p where not p.archived and (p.id = private.my_project_id() or p.id in (select id from viewable))
  ),
  meetings as (
    select p.id as project_id, p.name, p.timezone, p.can_view, m.id, m.meeting_date as day, m.start_time, m.status::text as status
    from places p join public.meetings m on m.project_id = p.id and m.meeting_date between p_from - 1 and p_to + 1
    union all
    select p.id, p.name, p.timezone, p.can_view, null, d.day, d.start_time,
      case when d.day < private.project_today(p.id) then 'not_recorded' else 'scheduled' end
    from places p cross join lateral private.scheduled_dates(p.id, p_from - 1, p_to + 1) d
    where not exists (select 1 from public.meetings m where m.project_id = p.id
      and (m.scheduled_for = d.day or m.scheduled_for is null and m.meeting_date = d.day and d.day < private.project_today(p.id)))
  ),
  -- The end of the week, and then the project's own number of days.
  weeks as (
    select p.*, w::date as week_start, w::date + 6 + p.report_due_weekday as due_on
    from places p cross join me
    cross join lateral generate_series(private.week_of(p_from)::timestamp - interval '2 weeks', p_to::timestamp, interval '1 week') as w
    where p.weekly_reports and w::date + 6 >= case when p.mine then greatest(p.reports_from, me.joined) else p.reports_from end
  ),
  items as (
    select 'time' as kind, e.id::text as id, e.profile_id, e.project_id, p.name as project, e.started_at as start_at,
      -- A clock someone forgot to stop is drawn up to where it stops counting.
      case when e.ended_at is null and stops.at < now() then stops.at else e.ended_at end as end_at,
      null::date as day, null::date as last_day, e.note, case when e.profile_id = me.id then l.name end as title,
      case when e.kind = 'break' then 'break' when e.ended_at is null then 'running' end as status, null::text as link, null::text as location
    from me join public.time_entries e on e.started_at < me.range_end and e.started_at > me.range_start - interval '1 day'
      and coalesce(e.ended_at, now()) > me.range_start
    left join public.projects p on p.id = e.project_id
    left join public.time_labels l on l.id = e.label_id
    cross join lateral (select private.clock_limit(min(s.started_at), me.zone) as at
      from public.time_entries s where s.shift_id = e.shift_id and s.profile_id = e.profile_id) as stops
    where (p_kinds is null or 'time' = any (p_kinds)) and (e.profile_id = me.id or e.kind = 'work' and e.ended_at is not null
      and private.is_shared(e.profile_id, 'time', e.sharing, e.shared_with))
    union all
    select 'event', e.id::text, e.profile_id, case when shown.all_of_it then e.project_id end, case when shown.all_of_it then p.name end,
      e.start_at, e.end_at, e.starts_on, e.ends_on, case when shown.all_of_it then e.notes end, case when shown.all_of_it then e.title end,
      case when not shown.all_of_it then 'busy' end, null, case when shown.all_of_it then e.location end
    from me join public.events e on e.start_at < me.range_end and e.end_at > me.range_start or e.starts_on <= p_to and e.ends_on >= p_from
    cross join lateral (select e.profile_id = me.id or not private.is_only_busy(e.profile_id, e.sharing, e.as_busy) as all_of_it) as shown
    left join public.projects p on p.id = e.project_id
    where e.profile_id = me.id or private.is_shared(e.profile_id, 'event', e.sharing, e.shared_with)
    union all
    select 'to_do', t.id::text, t.profile_id, t.project_id, p.name, null, null, t.due_on, t.due_on, t.notes, t.title,
      case when t.done then 'done' end, case when t.profile_id = me.id then '/to-dos' end, null
    from me join public.to_dos t on t.due_on between p_from and p_to
    left join public.projects p on p.id = t.project_id
    where t.profile_id = me.id or private.is_shared(t.profile_id, 'to_do', t.sharing, t.shared_with)
    union all
    select 'meeting', coalesce(m.id::text, m.project_id || ' ' || m.day), null, m.project_id, m.name, at.start_at, null, null, null, null, null,
      m.status, case when m.can_view then coalesce('/meetings/' || m.id, '/projects/' || m.project_id) else '/my/attendance' end, null
    from me cross join meetings m
    cross join lateral (select (m.day + m.start_time) at time zone m.timezone as start_at) as at
    where at.start_at >= me.range_start and at.start_at < me.range_end and (m.can_view or m.day >= me.joined)
    union all
    select 'report', w.id || ' ' || w.week_start, null, w.id, w.name, null, null, w.due_on, w.due_on, null, null,
      case when w.mine then coalesce(r.status, 'due') else 'team' end,
      case when not w.mine then '/projects/' || w.id || '/weekly-reports' when r.status is not null then '/my/reports/' || w.week_start end, null
    from weeks w left join private.my_weeks() r on w.mine and r.week_start = w.week_start
    where w.due_on between p_from and p_to and (p_kinds is null or 'report' = any (p_kinds))
  )
  select * from items
$function$;

CREATE OR REPLACE FUNCTION private.audit_time(p_action text, p_before time_entries, p_after time_entries)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- That someone changed their own time is kept; when, and on which project, is theirs alone.
  select private.write_audit(p_action, 'time', coalesce(p_after.id, p_before.id), null, null, null)
$function$;

-- What earlier time entries in the audit log said about when and where.
update public.audit_log set before = null, after = null, related_id = null where entity = 'time';

revoke execute on function private.still_waiting(public.review_requests) from public, anon, authenticated;
revoke execute on function private.is_working(public.employees) from public, anon, authenticated;
