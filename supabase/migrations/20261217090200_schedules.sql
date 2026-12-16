-- Regular meeting schedules. Each edit adds a version that applies from that
-- day on, so results for past dates never change.

create table public.project_schedules (
  project_id uuid not null references public.projects (id) on delete cascade,
  effective_from date not null,
  -- 1 is Monday and 7 is Sunday. Empty means no regular meetings.
  weekdays smallint[] not null check (weekdays <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),
  start_time time,
  -- True while the project is archived, so restoring it brings the schedule back.
  paused boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  primary key (project_id, effective_from),
  check (cardinality(weekdays) = 0 or start_time is not null)
);
alter table public.project_schedules enable row level security;
revoke all on public.project_schedules from anon, authenticated;

create function private.project_today(p_project_id uuid) returns date
language sql stable set search_path = ''
as $$ select (now() at time zone timezone)::date from public.projects where id = p_project_id $$;

grant select, delete, insert (project_id, effective_from, weekdays, start_time, paused)
  on public.project_schedules to authenticated;
create policy "admins read schedules" on public.project_schedules for select to authenticated
  using ((select private.is_admin()));
-- Versions already in force before today cannot be touched, by anyone.
create policy "admins add schedules from today" on public.project_schedules for insert to authenticated
  with check ((select private.is_admin()) and effective_from >= private.project_today(project_id));
create policy "admins replace schedules from today" on public.project_schedules for delete to authenticated
  using ((select private.is_admin()) and effective_from >= private.project_today(project_id));

-- Saves a new version from today, or from the project's start date if that is
-- still to come. Does nothing when the schedule is unchanged.
create function private.set_schedule(p_project_id uuid, p_weekdays smallint[], p_start_time time) returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  today date := private.project_today(p_project_id);
  project public.projects;
  latest public.project_schedules;
  days smallint[] := array(select distinct unnest(p_weekdays) order by 1);
begin
  select * into strict project from public.projects where id = p_project_id;
  select * into latest from public.project_schedules
    where project_id = p_project_id order by effective_from desc limit 1;
  if latest is null and cardinality(days) = 0 then return; end if;
  if latest.effective_from <= today
    and (latest.weekdays, latest.start_time, latest.paused) is not distinct from (days, p_start_time, project.archived)
  then return; end if;

  delete from public.project_schedules
    where project_id = p_project_id and effective_from >= greatest(today, project.start_date);
  insert into public.project_schedules (project_id, effective_from, weekdays, start_time, paused)
  values (p_project_id, greatest(today, project.start_date), days, p_start_time, project.archived);
end
$$;

-- An archived project has no scheduled meetings from that day on.
create function private.pause_schedule() returns trigger
language plpgsql set search_path = ''
as $$
begin
  perform private.set_schedule(new.id, s.weekdays, s.start_time) from (
    select weekdays, start_time from public.project_schedules
    where project_id = new.id order by effective_from desc limit 1) as s;
  return null;
end
$$;
create trigger pause_schedule after update on public.projects
  for each row when (old.archived is distinct from new.archived)
  execute function private.pause_schedule();

-- Creates a project, or updates one when p_id is given, together with its
-- schedule, so one is never saved without the other. Returns null when there
-- is no such project.
create function public.save_project(
  p_name text, p_timezone text, p_threshold integer, p_weekdays smallint[],
  p_start_time time default null, p_description text default null, p_start_date date default null,
  p_id uuid default null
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
    insert into public.projects (name, description, timezone, start_date, low_attendance_threshold)
    values (p_name, p_description, p_timezone, p_start_date, p_threshold)
    returning id into saved;
  else
    update public.projects set name = p_name, description = p_description, timezone = p_timezone,
      start_date = p_start_date, low_attendance_threshold = p_threshold
    where id = p_id returning id into saved;
  end if;
  if saved is not null then
    perform private.set_schedule(saved, p_weekdays, p_start_time);
  end if;
  return saved;
end
$$;

-- The dates a project was, or is, due to meet. A null p_from means no limit.
create function private.scheduled_dates(p_project_id uuid, p_from date, p_to date)
returns table (day date, start_time time)
language sql stable set search_path = ''
as $$
  select d.day::date, v.start_time
  from (
    select s.*, lead(s.effective_from) over (order by s.effective_from) as next_from
    from public.project_schedules s where s.project_id = p_project_id
  ) as v
  cross join lateral generate_series(
    greatest(v.effective_from, p_from)::timestamp, least(v.next_from - 1, p_to)::timestamp, interval '1 day') as d (day)
  where not v.paused and extract(isodow from d.day)::smallint = any (v.weekdays)
$$;

-- A new meeting at the scheduled date and time stands for that date, unless
-- another meeting already does.
create function private.link_to_schedule() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.scheduled_for := (
    select s.day from private.scheduled_dates(new.project_id, new.meeting_date, new.meeting_date) as s
    where s.start_time = new.start_time and not exists (
      select 1 from public.meetings m where m.project_id = new.project_id and m.scheduled_for = new.meeting_date));
  return new;
end
$$;
create trigger link_to_schedule before insert on public.meetings
  for each row execute function private.link_to_schedule();

create function private.keep_started_meetings() returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception 'a meeting that was started cannot be cancelled' using errcode = '22023';
end
$$;
create trigger keep_started_meetings before update on public.meetings
  for each row when (old.status = 'held' and new.status = 'cancelled')
  execute function private.keep_started_meetings();

-- Every scheduled date in a range with what became of it: held, cancelled,
-- not_recorded, or not_started for today. On a past date, an unscheduled
-- meeting on the same day counts as the scheduled one having been held.
create function private.schedule_days(p_project_id uuid, p_from date, p_to date, p_today date)
returns table (day date, start_time time, status text, meeting_id uuid)
language sql stable set search_path = ''
as $$
  select coalesce(d.day, linked.scheduled_for), coalesce(linked.start_time, d.start_time),
    coalesce(linked.status::text, other.status::text,
      case when d.day < p_today then 'not_recorded' else 'not_started' end),
    coalesce(linked.id, other.id)
  from private.scheduled_dates(p_project_id, p_from, p_to) as d
  full join (
    select * from public.meetings m
    where m.project_id = p_project_id and m.scheduled_for <= p_to
      and (p_from is null or m.scheduled_for >= p_from)
  ) as linked on linked.scheduled_for = d.day
  left join lateral (
    select m.id, m.status from public.meetings m
    where linked.id is null and d.day < p_today
      and m.project_id = p_project_id and m.meeting_date = d.day and m.scheduled_for is null
    order by m.start_time limit 1
  ) as other on true
$$;

-- Starts the meeting scheduled on a date, or cancels it when there is a reason.
-- If it was already started or cancelled, returns that one unchanged, so two
-- taps or two admins always end up in the same meeting.
create function public.save_scheduled_meeting(
  p_project_id uuid, p_date date, p_cancel_reason text default null
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  scheduled_time time;
  saved uuid;
begin
  if not private.is_admin() then
    raise exception 'only an admin can start a meeting' using errcode = '42501';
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

-- Every meeting due today across all projects, each in its own timezone.
create function public.today_meetings() returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'project_id', p.id,
    'project_name', p.name,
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
$$;

-- A project's meetings with its unrecorded scheduled dates, newest first.
create function public.project_meetings(p_project_id uuid, p_limit integer default null) returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with listed as (
    select m.id, m.meeting_date as day, m.start_time, m.name, m.status::text, m.cancel_reason,
      (select count(*) from public.attendance a where a.meeting_id = m.id) as attended,
      -- The start of the notes, on one line.
      nullif(left(btrim(regexp_replace(left(m.notes, 1000), '\s+', ' ', 'g')), 140), '') as notes_preview
    from public.meetings m where m.project_id = p_project_id
    union all
    select null, d.day, d.start_time, private.meeting_name(d.day, d.start_time), d.status, null, 0, null
    from private.project_today(p_project_id) as today
    cross join lateral private.schedule_days(p_project_id, null, today, today) as d
    where d.status = 'not_recorded'
    order by day desc, start_time desc
    limit p_limit
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'meeting_date', day, 'start_time', to_char(start_time, 'HH24:MI'), 'name', name, 'status', status,
    'cancel_reason', cancel_reason, 'attended', attended, 'notes_preview', notes_preview
  ) order by day desc, start_time desc), '[]'::jsonb) from listed
$$;

revoke execute on function
  public.save_project(text, text, integer, smallint[], time, text, date, uuid),
  public.save_scheduled_meeting(uuid, date, text),
  public.today_meetings(),
  public.project_meetings(uuid, integer)
  from public, anon;
grant execute on function
  public.save_project(text, text, integer, smallint[], time, text, date, uuid),
  public.save_scheduled_meeting(uuid, date, text),
  public.today_meetings(),
  public.project_meetings(uuid, integer)
  to authenticated;
revoke execute on function
  private.meeting_name(date, time),
  private.project_today(uuid),
  private.set_schedule(uuid, smallint[], time),
  private.scheduled_dates(uuid, date, date),
  private.schedule_days(uuid, date, date, date)
  from public, anon;
grant execute on function
  private.meeting_name(date, time),
  private.project_today(uuid),
  private.set_schedule(uuid, smallint[], time),
  private.scheduled_dates(uuid, date, date),
  private.schedule_days(uuid, date, date, date)
  to authenticated;
