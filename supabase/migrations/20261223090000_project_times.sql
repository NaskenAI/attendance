-- Times are shown in the project's timezone, with its name, so every function
-- that returns a time also returns the timezone it is in.

-- The same as before, with the timezone, and without archived projects.
create or replace function public.today_meetings() returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'project_id', p.id,
    'project_name', p.name,
    'timezone', p.timezone,
    'day', d.day,
    'start_time', to_char(d.start_time, 'HH24:MI'),
    'meeting_id', d.meeting_id,
    'status', case when d.status = 'held' and m.finished_at is not null then 'done'
      when d.status = 'held' then 'in_progress' else d.status end,
    'cancel_reason', m.cancel_reason,
    'attended', (select count(*) from public.attendance a where a.meeting_id = m.id)
  ) order by d.start_time, p.name, p.id), '[]'::jsonb)
  from public.projects p
  cross join lateral (select (now() at time zone p.timezone)::date as today) as clock
  cross join lateral private.schedule_days(p.id, today, today, today) as d
  left join public.meetings m on m.id = d.meeting_id
  where not p.archived
$$;

-- The same as before, with the timezone.
create or replace function public.my_account() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', e.id, 'full_name', e.full_name, 'employee_id', e.employee_id, 'email', e.email,
    'start_date', e.start_date, 'project_id', p.id, 'project_name', p.name, 'timezone', p.timezone,
    'share_reports', p.share_reports)
  from public.employees e join public.projects p on p.id = e.project_id
  where e.id = private.my_employee_id()
$$;

-- The report function is long and only gains a timezone in four places, so it is
-- edited in place, as in an earlier migration. Anything unexpected stops this.
do $$
declare
  source text := pg_get_functiondef('private.attendance_report(uuid, text, date, date, uuid, boolean)'::regprocedure);
  edits constant text[] := array[
    '''name'', name, ''threshold'', threshold)', '''name'', name, ''timezone'', timezone, ''threshold'', threshold)',
    '''id'', id, ''project_name'', project_name, ''meeting_date'', meeting_date,',
      '''id'', id, ''project_name'', project_name, ''timezone'', timezone, ''meeting_date'', meeting_date,',
    'select s.id as project_id, s.name as project_name, d.day,', 'select s.id as project_id, s.name as project_name, s.timezone, d.day,',
    '''project_name'', project_name, ''meeting_date'', day,', '''project_name'', project_name, ''timezone'', timezone, ''meeting_date'', day,'
  ];
begin
  for i in 1 .. array_length(edits, 1) by 2 loop
    if (length(source) - length(replace(source, edits[i], ''))) <> length(edits[i]) then
      raise exception 'attendance_report is not the version this migration expects';
    end if;
    source := replace(source, edits[i], edits[i + 1]);
  end loop;
  execute source;
end
$$;
