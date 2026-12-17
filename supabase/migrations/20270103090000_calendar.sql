-- Calendar events, sharing them "as busy", and a private link other calendars can subscribe to.

-- Sharing -------------------------------------------------------------------------

alter table public.sharing_settings drop constraint sharing_settings_kind_check;
alter table public.sharing_settings add constraint sharing_settings_kind_check check (kind in ('time', 'to_do', 'event'));
-- Others see that the person is busy, and nothing else.
alter table public.sharing_settings add column as_busy boolean not null default false
  constraint sharing_settings_busy_check check (not as_busy or kind = 'event');

-- Events --------------------------------------------------------------------------

create table public.events (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (title = btrim(title) and char_length(title) between 1 and 200),
  -- Either two moments, or the first and last of some whole days.
  start_at timestamptz,
  end_at timestamptz,
  starts_on date,
  ends_on date,
  project_id uuid references public.projects (id) on delete set null,
  location text check (char_length(location) between 1 and 500),
  notes text check (char_length(notes) between 1 and 2000),
  -- Empty: the person's own setting, also for "as busy".
  sharing public.sharing_level,
  shared_with uuid[] not null default '{}',
  as_busy boolean not null default false,
  created_at timestamptz not null default now(),
  constraint events_when_check check (
    num_nonnulls(start_at, end_at) = 2 and num_nonnulls(starts_on, ends_on) = 0 and end_at > start_at and end_at - start_at <= interval '60 days'
    or num_nonnulls(start_at, end_at) = 0 and num_nonnulls(starts_on, ends_on) = 2 and ends_on between starts_on and starts_on + 60),
  constraint events_people_check
    check (cardinality(shared_with) <= 50 and (sharing is not distinct from 'people') = (cardinality(shared_with) > 0)),
  -- Busy for whom? Only when the event says itself who else may see it.
  constraint events_busy_check check (not as_busy or sharing is not null and sharing <> 'private')
);
create index events_person_idx on public.events (profile_id);
create index events_project_idx on public.events (project_id);
create index events_start_idx on public.events (start_at);
create index events_day_idx on public.events (starts_on);

-- Whether the people an event is shared with see only that its owner is busy.
create function private.is_only_busy(p_profile_id uuid, p_sharing public.sharing_level, p_as_busy boolean) returns boolean
language sql stable security definer set search_path = ''
as $$
  select case when p_sharing is null
    then coalesce((select s.as_busy from public.sharing_settings s where s.profile_id = p_profile_id and s.kind = 'event'), false)
    else p_as_busy end
$$;

alter table public.events enable row level security;
revoke all on public.events from anon, authenticated;
-- Written through save_event, which knows the person's timezone.
grant select (id, profile_id, title, start_at, end_at, starts_on, ends_on, project_id, location, notes, created_at), delete
  on public.events to authenticated;
create policy "people manage their own events" on public.events for all to authenticated
  using (profile_id = (select auth.uid()) and (select private.is_member()))
  with check (profile_id = (select auth.uid()) and (select private.is_member()));
-- A row cannot hide some of its columns, so a busy block comes only from the timeline function.
create policy "people read events that are shared with them in full" on public.events for select to authenticated
  using (private.is_shared(profile_id, 'event', sharing, shared_with) and not private.is_only_busy(profile_id, sharing, as_busy));

-- Adds an event of my own, or changes one. Times are as my clock shows them.
create function public.save_event(
  p_title text, p_all_day boolean, p_start timestamp, p_end timestamp, p_id uuid default null, p_project_id uuid default null,
  p_location text default null, p_notes text default null, p_sharing public.sharing_level default null, p_people uuid[] default '{}',
  p_as_busy boolean default false
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  zone text := private.my_zone();
  saved uuid := coalesce(p_id, gen_random_uuid());
  earlier public.events;
begin
  if not private.is_member() then
    raise exception 'only people with an account have a calendar' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or (case when p_all_day then p_end::date < p_start::date else p_end <= p_start end) then
    raise exception 'an event ends after it starts' using errcode = 'PT422';
  end if;
  if p_id is not null then
    select * into earlier from public.events where id = p_id and profile_id = auth.uid() for update;
    if not found then
      raise exception 'no such event' using errcode = 'PT404';
    end if;
  end if;
  if p_project_id is not null and p_project_id is distinct from earlier.project_id then
    perform private.check_time_target(p_project_id, null);
  end if;
  insert into public.events as e (id, profile_id, title, start_at, end_at, starts_on, ends_on, project_id, location, notes, sharing, shared_with, as_busy)
  values (saved, auth.uid(), p_title,
    case when not p_all_day then p_start at time zone zone end, case when not p_all_day then p_end at time zone zone end,
    case when p_all_day then p_start::date end, case when p_all_day then p_end::date end,
    p_project_id, p_location, p_notes, p_sharing, p_people, p_as_busy and p_sharing is distinct from 'private' and p_sharing is not null)
  on conflict (id) do update set title = excluded.title, start_at = excluded.start_at, end_at = excluded.end_at,
    starts_on = excluded.starts_on, ends_on = excluded.ends_on, project_id = excluded.project_id, location = excluded.location,
    notes = excluded.notes, sharing = excluded.sharing, shared_with = excluded.shared_with, as_busy = excluded.as_busy
  where e.profile_id = auth.uid();
  return saved;
end
$$;

-- The timeline, now with events ---------------------------------------------------

-- What happens between two days, for the person asking. The timeline and the calendar link both read it.
create function private.timeline_items(p_from date, p_to date, p_kinds text[] default null)
returns table (kind text, id text, profile_id uuid, project_id uuid, project text, start_at timestamptz, end_at timestamptz,
  day date, last_day date, note text, title text, status text, link text, location text)
language sql stable security definer set search_path = ''
as $$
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
      and (e.project_id in (select id from viewable) or private.is_shared(e.profile_id, 'time', e.sharing, e.shared_with)))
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
$$;

-- An item has a start (and an end, unless it is running or a meeting) or only a day.
-- Something that lasts several whole days is given once for each.
create or replace function public.timeline(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('timezone', me.zone, 'items', coalesce((
    select jsonb_agg(jsonb_build_object('kind', i.kind, 'id', i.id || case when i.last_day > i.day then ' ' || d.day else '' end,
        'own', i.profile_id is not distinct from me.id,
        'person_id', nullif(i.profile_id, me.id), 'person', case when i.profile_id <> me.id then private.person_name(i.profile_id) end,
        'project_id', i.project_id, 'project', i.project, 'title', i.title, 'start', private.local_text(i.start_at, me.zone),
        'end', private.local_text(i.end_at, me.zone), 'day', d.day, 'note', i.note, 'status', i.status, 'link', i.link, 'location', i.location,
        -- What only its owner may know, for the form that changes it.
        'event', case when e.id is not null then jsonb_build_object('id', e.id, 'starts_on', e.starts_on, 'ends_on', e.ends_on,
          'sharing', e.sharing, 'shared_with', e.shared_with, 'as_busy', e.as_busy) end)
      order by i.start_at nulls first, d.day, i.kind, i.id)
    from private.timeline_items(p_from, p_to) i
    -- Only whole days are spread out. (greatest and least skip a null, so a timed item would otherwise be on every day.)
    left join lateral (select g::date as day from generate_series(greatest(i.day, p_from)::timestamp, least(i.last_day, p_to)::timestamp, interval '1 day') g
      where i.day is not null) d on true
    left join public.events e on i.kind = 'event' and i.profile_id = me.id and e.id::text = i.id), '[]'))
  from (select auth.uid() as id, private.my_zone() as zone
    where private.is_member() and private.check_time_range(p_from, p_to) and p_to - p_from <= 45) as me
$$;

-- The link other calendars can subscribe to ---------------------------------------

-- Only a hash, so that nobody can open a calendar with what is stored here.
create table public.calendar_links (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  token_hash bytea not null unique,
  created_at timestamptz not null default now()
);
alter table public.calendar_links enable row level security;
revoke all on public.calendar_links from anon, authenticated;

-- When my link was made. Empty when there is none.
create function public.calendar_link() returns timestamptz
language sql stable security definer set search_path = ''
as $$ select created_at from public.calendar_links where profile_id = auth.uid() and private.is_member() $$;

-- Makes a link, which ends the one before. This is the only time its secret part can be read.
create function public.new_calendar_link() returns text
language plpgsql security definer set search_path = ''
as $$
declare
  token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not private.is_member() then
    raise exception 'only people with an account have a calendar' using errcode = '42501';
  end if;
  insert into public.calendar_links (profile_id, token_hash) values (auth.uid(), sha256(convert_to(token, 'UTF8')))
  on conflict (profile_id) do update set token_hash = excluded.token_hash, created_at = now();
  return token;
end
$$;

create function public.stop_calendar_link() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_member() then
    raise exception 'only people with an account have a calendar' using errcode = '42501';
  end if;
  delete from public.calendar_links where profile_id = auth.uid();
end
$$;

/*
 * For the server only: what a link shows. Its owner's events and open to-dos, and the
 * meetings of their projects, from 90 days ago to a year ahead. Nothing for a link
 * that was replaced or turned off, or when its owner no longer has access.
 */
create function public.calendar_feed(p_token text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  person uuid := (select profile_id from public.calendar_links where token_hash = sha256(convert_to(p_token, 'UTF8')));
begin
  if person is null then
    return null;
  end if;
  -- From here on it reads as that person, so that the rules are the ones on their own timeline.
  perform set_config('request.jwt.claims', jsonb_build_object('sub', person, 'role', 'authenticated')::text, true);
  if not private.is_member() then
    return null;
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('kind', i.kind, 'id', i.id, 'title', i.title, 'project', i.project,
        'start', to_char(i.start_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'end', to_char(i.end_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
        'day', i.day, 'last_day', i.last_day, 'note', i.note, 'location', i.location)
      order by coalesce(i.start_at, i.day::timestamp at time zone 'UTC'), i.id), '[]')
    from private.timeline_items(current_date - 90, current_date + 365, '{event,to_do,meeting}') i
    where i.kind = 'event' and i.profile_id = person or i.kind = 'to_do' and i.profile_id = person and i.status is null
      or i.kind = 'meeting' and i.status in ('held', 'scheduled'));
end
$$;

-- Who may call what ---------------------------------------------------------------

revoke execute on function private.is_only_busy(uuid, public.sharing_level, boolean), private.timeline_items(date, date, text[]),
  public.save_event(text, boolean, timestamp, timestamp, uuid, uuid, text, text, public.sharing_level, uuid[], boolean),
  public.calendar_link(), public.new_calendar_link(), public.stop_calendar_link(), public.calendar_feed(text)
from public, anon, authenticated;
grant execute on function private.is_only_busy(uuid, public.sharing_level, boolean) to authenticated;
grant execute on function
  public.save_event(text, boolean, timestamp, timestamp, uuid, uuid, text, text, public.sharing_level, uuid[], boolean),
  public.calendar_link(), public.new_calendar_link(), public.stop_calendar_link() to authenticated;
grant execute on function public.calendar_feed(text) to service_role;
