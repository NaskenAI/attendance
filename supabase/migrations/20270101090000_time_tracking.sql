-- Time tracking for everyone with an account: a clock, entries added by hand, and
-- who else can see them. Every time is a whole minute by the server's clock.

create extension if not exists btree_gist with schema extensions;

-- Who is asking ------------------------------------------------------------------

-- The owner, managers, and employees who are active now.
create function private.is_member() returns boolean
language sql stable security definer set search_path = ''
as $$ select private.is_admin() or private.my_employee_id() is not null $$;

-- The name colleagues know someone by. It still works after they left.
create function private.person_name(p_profile_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select e.full_name from public.employees e where e.profile_id = p.id or e.email = p.email
      order by (e.profile_id = p.id) desc nulls last, e.created_at desc limit 1),
    p.full_name, p.email)
  from public.profiles p where p.id = p_profile_id
$$;

-- Sharing, the same for every kind of item ----------------------------------------

create type public.sharing_level as enum ('private', 'team', 'people', 'everyone');

-- What each person's items of a kind follow, unless an item has a setting of its own.
create table public.sharing_settings (
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('time')),
  sharing public.sharing_level not null default 'private',
  shared_with uuid[] not null default '{}',
  primary key (profile_id, kind),
  constraint sharing_settings_people_check
    check (cardinality(shared_with) <= 50 and (sharing = 'people') = (cardinality(shared_with) > 0))
);
alter table public.sharing_settings enable row level security;
revoke all on public.sharing_settings from anon, authenticated;
grant select, insert, update on public.sharing_settings to authenticated;
create policy "people manage their own sharing" on public.sharing_settings for all to authenticated
  using (profile_id = (select auth.uid()) and (select private.is_member()))
  with check (profile_id = (select auth.uid()) and (select private.is_member()));

-- Someone's team is everyone on the project they are on today, and whoever can view it.
create function private.is_in_team_of(p_profile_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.employees e
    where e.profile_id = p_profile_id and e.status = 'active'
      and (e.project_id = private.my_project_id() or private.can_view_project(e.project_id)))
$$;

-- Whether an item is shared with the person asking. Nobody, the owner of the site
-- included, gets past "private".
create function private.is_shared(p_profile_id uuid, p_kind text, p_sharing public.sharing_level, p_shared_with uuid[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_member() and case coalesce(p_sharing, s.sharing, 'private')
    when 'everyone' then true
    when 'team' then private.is_in_team_of(p_profile_id)
    when 'people' then auth.uid() = any (case when p_sharing is null then s.shared_with else p_shared_with end)
    else false
  end
  from (select 1) as one
  left join public.sharing_settings s on s.profile_id = p_profile_id and s.kind = p_kind
$$;

-- Names only. Two people with the same name are told apart by their email.
create function public.people_to_share_with() returns table (id uuid, name text)
language sql stable security definer set search_path = ''
as $$
  with people as (
    select p.id, p.email, private.person_name(p.id) as name from public.profiles p
    where private.is_member() and p.id <> auth.uid() and (p.role in ('super_admin', 'admin')
      or p.role = 'employee' and exists (select 1 from public.employees e where e.profile_id = p.id and e.status = 'active'))
  )
  select id, case when count(*) over (partition by lower(name)) > 1 and name <> email then name || ' (' || email || ')' else name end
  from people order by lower(name), email
$$;

-- Tables --------------------------------------------------------------------------

create table public.time_settings (
  profile_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  -- Empty: the timezone of their project.
  timezone text,
  daily_minutes integer check (daily_minutes between 1 and 1440),
  weekly_minutes integer check (weekly_minutes between 1 and 10080)
);
alter table public.time_settings enable row level security;
revoke all on public.time_settings from anon, authenticated;
grant select, insert, update on public.time_settings to authenticated;
create policy "people manage their own time settings" on public.time_settings for all to authenticated
  using (profile_id = (select auth.uid()) and (select private.is_member()))
  with check (profile_id = (select auth.uid()) and (select private.is_member()));
create trigger check_timezone before insert or update of timezone on public.time_settings
  for each row when (new.timezone is not null) execute function private.check_project_timezone();

-- Belong to one person. Nobody else can read their names, whatever is shared.
create table public.time_labels (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, profile_id)
);
create unique index time_labels_name_key on public.time_labels (profile_id, lower(name));
alter table public.time_labels enable row level security;
revoke all on public.time_labels from anon, authenticated;
grant select, insert (name), update (name, archived) on public.time_labels to authenticated;
create policy "people manage their own labels" on public.time_labels for all to authenticated
  using (profile_id = (select auth.uid()) and (select private.is_member()))
  with check (profile_id = (select auth.uid()) and (select private.is_member()));

create function private.limit_labels() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (select count(*) from public.time_labels where profile_id = new.profile_id) >= 100 then
    raise exception 'a person can have at most 100 labels' using errcode = 'PT409';
  end if;
  return new;
end
$$;
create trigger limit_labels before insert on public.time_labels for each row execute function private.limit_labels();

create table public.time_entries (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- Everything between one clock-in and its clock-out. An entry added by hand has its own.
  shift_id uuid not null,
  kind text not null check (kind in ('work', 'break')),
  project_id uuid references public.projects (id) on delete restrict,
  label_id uuid,
  started_at timestamptz not null,
  -- Empty while it is running.
  ended_at timestamptz check (ended_at > started_at),
  note text check (char_length(note) between 1 and 500),
  manual boolean not null default false,
  edited_at timestamptz,
  unlocked_until timestamptz,
  -- Empty: the person's own setting.
  sharing public.sharing_level,
  shared_with uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  foreign key (label_id, profile_id) references public.time_labels (id, profile_id) on delete cascade,
  constraint time_entries_target_check check (num_nonnulls(project_id, label_id) = case kind when 'work' then 1 else 0 end),
  constraint time_entries_people_check
    check (cardinality(shared_with) <= 50 and (sharing is not distinct from 'people') = (cardinality(shared_with) > 0)),
  constraint time_entries_no_overlap exclude using gist (profile_id with =, tstzrange(started_at, ended_at) with &&)
    deferrable initially immediate
);
-- Nobody can be clocked in twice.
create unique index time_entries_one_running on public.time_entries (profile_id) where ended_at is null;
create index time_entries_person_idx on public.time_entries (profile_id, started_at);
create index time_entries_project_idx on public.time_entries (project_id, started_at);
create index time_entries_shift_idx on public.time_entries (shift_id);

alter table public.time_entries enable row level security;
revoke all on public.time_entries from anon, authenticated;
-- Whom an entry is shared with is for its owner only, who reads it through my_time.
grant select (id, profile_id, kind, project_id, label_id, started_at, ended_at, note, manual, edited_at, unlocked_until, created_at)
  on public.time_entries to authenticated;
create policy "people read their own time" on public.time_entries for select to authenticated
  using (profile_id = (select auth.uid()) and (select private.is_member()));
create policy "managers read project time, and others what is shared with them" on public.time_entries
  for select to authenticated
  using (kind = 'work' and (project_id in (select private.viewable_projects())
    or private.is_shared(profile_id, 'time', sharing, shared_with)));

-- Small rules ---------------------------------------------------------------------

create function private.this_minute() returns timestamptz
language sql stable set search_path = ''
as $$ select date_trunc('minute', now()) $$;

create function private.my_zone() returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select timezone from public.time_settings where profile_id = auth.uid()),
    (select timezone from public.projects where id = private.my_project_id()),
    'Asia/Kolkata')
$$;

-- Twelve hours after clocking in, or the next 3 am, whichever comes first.
create function private.clock_limit(p_started_at timestamptz, p_zone text) returns timestamptz
language sql stable set search_path = ''
as $$
  select least(p_started_at + interval '12 hours',
    (case when local::time < '03:00' then local::date else local::date + 1 end + time '03:00') at time zone p_zone)
  from (select p_started_at at time zone p_zone as local) as clock
$$;

create function private.is_time_locked(p_ended_at timestamptz, p_unlocked_until timestamptz) returns boolean
language sql stable set search_path = ''
as $$ select coalesce(p_ended_at < now() - interval '7 days' and coalesce(p_unlocked_until, '-infinity') < now(), false) $$;

-- The minutes of a stretch of time on each calendar day it touches.
create function private.minutes_by_day(p_started_at timestamptz, p_ended_at timestamptz, p_zone text)
returns table (day date, minutes integer)
language sql stable set search_path = ''
as $$
  select d::date, (extract(epoch from
    least(p_ended_at, (d + interval '1 day') at time zone p_zone) - greatest(p_started_at, d at time zone p_zone)) / 60)::integer
  from generate_series(
    (p_started_at at time zone p_zone)::date::timestamp,
    ((p_ended_at - interval '1 minute') at time zone p_zone)::date::timestamp,
    interval '1 day') as d
$$;

create function private.local_text(p_at timestamptz, p_zone text) returns text
language sql stable set search_path = ''
as $$ select to_char(p_at at time zone p_zone, 'YYYY-MM-DD"T"HH24:MI') $$;

-- Until when an entry of my own counts. A running one counts up to now, and a
-- forgotten one not at all until its owner says when they stopped.
create function private.counts_until(p_entry public.time_entries, p_zone text) returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select case
    when p_entry.ended_at is not null then p_entry.ended_at
    when now() < private.clock_limit((select min(started_at) from public.time_entries where shift_id = p_entry.shift_id), p_zone)
      and private.this_minute() > p_entry.started_at then private.this_minute()
  end
$$;

-- Projects the person is on or can view, and their own labels.
create function private.check_time_target(p_project_id uuid, p_label_id uuid) returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if num_nonnulls(p_project_id, p_label_id) <> 1 then
    raise exception 'choose a project or a label' using errcode = '22023';
  end if;
  if p_label_id is not null and not exists (
      select 1 from public.time_labels where id = p_label_id and profile_id = auth.uid() and not archived)
    or p_project_id is not null and not exists (
      select 1 from public.projects where id = p_project_id and not archived
        and (id = private.my_project_id() or private.can_view_project(id)))
  then
    raise exception 'you cannot track time on this' using errcode = '42501';
  end if;
end
$$;

-- The owner of the site reads the audit log, so time on a label and breaks leave no details in it.
create function private.audit_time(p_action text, p_before public.time_entries, p_after public.time_entries) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  zone text := private.my_zone();
  details jsonb[];
  entry public.time_entries;
begin
  foreach entry in array array[p_before, p_after] loop
    details := details || case
      when entry.id is null then null
      when entry.project_id is null then jsonb_build_object('personal', true)
      else jsonb_build_object('project', (select name from public.projects where id = entry.project_id),
        'start', private.local_text(entry.started_at, zone), 'end', private.local_text(entry.ended_at, zone), 'timezone', zone)
    end;
  end loop;
  perform private.write_audit(p_action, 'time', coalesce(p_after.id, p_before.id), coalesce(p_after.project_id, p_before.project_id),
    details[1], details[2]);
end
$$;

-- The clock -----------------------------------------------------------------------

-- One change at a time for each person, so two devices cannot both clock in.
create function private.lock_my_time() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_member() then
    raise exception 'only someone with an active account can track time' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('time:' || auth.uid()::text, 0));
end
$$;

create function private.my_running_entry() returns public.time_entries
language plpgsql security definer set search_path = ''
as $$
declare
  entry public.time_entries;
begin
  perform private.lock_my_time();
  select * into entry from public.time_entries where profile_id = auth.uid() and ended_at is null;
  if not found then
    raise exception 'you are not clocked in' using errcode = 'PT409';
  end if;
  return entry;
end
$$;

create function private.is_forgotten(p_entry public.time_entries) returns boolean
language sql stable security definer set search_path = ''
as $$
  select now() >= private.clock_limit(min(started_at), private.my_zone()) from public.time_entries where shift_id = p_entry.shift_id
$$;

-- Ends the running entry now and starts another. Within the same minute it only changes it.
create function private.continue_with(p_kind text, p_project_id uuid, p_label_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  running public.time_entries := private.my_running_entry();
  previous uuid;
begin
  if private.is_forgotten(running) then
    raise exception 'first say when you stopped' using errcode = 'PT409';
  end if;
  if private.this_minute() > running.started_at then
    update public.time_entries set ended_at = private.this_minute() where id = running.id;
    insert into public.time_entries (profile_id, shift_id, kind, project_id, label_id, started_at)
    values (running.profile_id, running.shift_id, p_kind, p_project_id, p_label_id, private.this_minute());
    return;
  end if;
  select id into previous from public.time_entries
  where shift_id = running.shift_id and ended_at = running.started_at and kind = p_kind
    and project_id is not distinct from p_project_id and label_id is not distinct from p_label_id;
  if found then
    delete from public.time_entries where id = running.id;
    update public.time_entries set ended_at = null where id = previous;
  else
    update public.time_entries set kind = p_kind, project_id = p_project_id, label_id = p_label_id, note = null,
      sharing = null, shared_with = '{}' where id = running.id;
  end if;
end
$$;

create function public.clock_in(p_project_id uuid default null, p_label_id uuid default null) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.lock_my_time();
  perform private.check_time_target(p_project_id, p_label_id);
  if exists (select 1 from public.time_entries where profile_id = auth.uid() and ended_at is null) then
    raise exception 'you are already clocked in' using errcode = 'PT409';
  end if;
  insert into public.time_entries (profile_id, shift_id, kind, project_id, label_id, started_at)
  values (auth.uid(), gen_random_uuid(), 'work', p_project_id, p_label_id, private.this_minute());
end
$$;

create function public.switch_work(p_project_id uuid default null, p_label_id uuid default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  running public.time_entries := private.my_running_entry();
begin
  perform private.check_time_target(p_project_id, p_label_id);
  if running.kind <> 'work' then
    raise exception 'you are on a break' using errcode = 'PT409';
  end if;
  if running.project_id is distinct from p_project_id or running.label_id is distinct from p_label_id then
    perform private.continue_with('work', p_project_id, p_label_id);
  end if;
end
$$;

create function public.start_break() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (private.my_running_entry()).kind <> 'work' then
    raise exception 'you are already on a break' using errcode = 'PT409';
  end if;
  perform private.continue_with('break', null, null);
end
$$;

create function public.end_break(p_project_id uuid default null, p_label_id uuid default null) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (private.my_running_entry()).kind <> 'break' then
    raise exception 'you are not on a break' using errcode = 'PT409';
  end if;
  perform private.check_time_target(p_project_id, p_label_id);
  perform private.continue_with('work', p_project_id, p_label_id);
end
$$;

create function public.set_clock_note(p_note text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  running public.time_entries := private.my_running_entry();
begin
  update public.time_entries set note = nullif(btrim(p_note), '') where id = running.id;
end
$$;

-- Ends a shift. A break that was still running is not kept, because work ended when it began.
create function private.end_shift(p_shift_id uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.time_entries where shift_id = p_shift_id and started_at >= p_at;
  update public.time_entries set ended_at = p_at where shift_id = p_shift_id and (ended_at is null or ended_at > p_at);
  delete from public.time_entries e where e.shift_id = p_shift_id and e.kind = 'break'
    and not exists (select 1 from public.time_entries later where later.shift_id = p_shift_id and later.started_at > e.started_at);
end
$$;

-- The days the shift touched, so that the page can show them to check.
create function public.clock_out() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  running public.time_entries := private.my_running_entry();
  started timestamptz;
begin
  if private.is_forgotten(running) then
    raise exception 'first say when you stopped' using errcode = 'PT409';
  end if;
  select min(started_at) into started from public.time_entries where shift_id = running.shift_id;
  perform private.end_shift(running.shift_id, private.this_minute());
  return jsonb_build_object('from', (started at time zone private.my_zone())::date, 'to', (now() at time zone private.my_zone())::date);
end
$$;

-- For a clock that was left running: when its owner says they stopped, in their own timezone.
create function public.answer_forgotten_clock(p_stopped timestamp) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  running public.time_entries := private.my_running_entry();
  stopped timestamptz := date_trunc('minute', p_stopped) at time zone private.my_zone();
  last public.time_entries;
begin
  if not private.is_forgotten(running) then
    raise exception 'this clock was not forgotten' using errcode = 'PT409';
  end if;
  if stopped is null or stopped > private.this_minute()
    or stopped < (select min(started_at) from public.time_entries where shift_id = running.shift_id) then
    raise exception 'the time is before the clock started, or in the future' using errcode = 'PT422';
  end if;
  perform private.end_shift(running.shift_id, stopped);
  -- Its end was typed, not clocked.
  update public.time_entries set edited_at = now() where id = (
    select id from public.time_entries where shift_id = running.shift_id order by started_at desc limit 1) returning * into last;
  if found then
    perform private.audit_time('time.edited', null, last);
  end if;
end
$$;

create function public.my_clock() returns jsonb
language sql stable security definer set search_path = ''
as $$
  with me as (select private.my_zone() as zone where private.is_member()),
  running as (
    select e as entry, (select min(started_at) from public.time_entries where shift_id = e.shift_id) as shift_started
    from public.time_entries e where e.profile_id = auth.uid() and e.ended_at is null
  ),
  last as (
    select project_id, label_id from public.time_entries where profile_id = auth.uid() and kind = 'work' order by started_at desc limit 1
  )
  select jsonb_build_object(
    'timezone', zone,
    'now', private.local_text(now(), zone),
    'running', (select jsonb_build_object('kind', (entry).kind, 'project_id', (entry).project_id, 'label_id', (entry).label_id,
        'note', (entry).note, 'started', private.local_text((entry).started_at, zone), 'shift_started', private.local_text(shift_started, zone),
        'forgotten', private.is_forgotten(entry)) from running),
    'worked_today', coalesce((
      select sum(d.minutes) from public.time_entries e
      cross join lateral private.minutes_by_day(e.started_at, private.counts_until(e, zone), zone) d
      where e.profile_id = auth.uid() and e.kind = 'work' and d.day = (now() at time zone zone)::date
        and (e.ended_at is null or e.ended_at > now() - interval '2 days')), 0),
    'last', (select to_jsonb(last) from last),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by lower(name)) from public.projects
      where not archived and (id = private.my_project_id() or private.can_view_project(id))), '[]'),
    'labels', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by lower(name)) from public.time_labels
      where profile_id = auth.uid() and not archived), '[]'))
  from me
$$;

-- Entries -------------------------------------------------------------------------

/*
 * Adds and changes entries of my own, all or none. Each item has:
 *   id      the entry to change; without it, a new one
 *   source  for a new one that was split off another in the same call: that entry's id
 *   kind, project_id, label_id, note
 *   start, end  in my timezone, such as "2026-12-16T09:30"
 */
create function public.save_time(p_entries jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  zone text := private.my_zone();
  item record;
  old public.time_entries;
  new public.time_entries;
  blank public.time_entries;
  sources jsonb := '{}';
begin
  perform private.lock_my_time();
  if jsonb_array_length(p_entries) not between 1 and 100 then
    raise exception 'too many entries at once' using errcode = '22023';
  end if;
  set constraints public.time_entries_no_overlap deferred;

  for item in
    select * from jsonb_to_recordset(p_entries) as i (id uuid, source uuid, kind text, project_id uuid, label_id uuid, note text,
      start timestamp, "end" timestamp)
    -- What was split off is checked against the entry as it was.
    order by i.id is null
  loop
    old := blank;
    if coalesce(item.id, item.source) is not null then
      select * into old from public.time_entries where id = coalesce(item.id, item.source) and profile_id = auth.uid() for update;
      if not found then
        raise exception 'this is not your entry' using errcode = '42501';
      end if;
      if item.source is not null and sources ? item.source::text then
        old := jsonb_populate_record(old, sources -> item.source::text);
      end if;
      if old.ended_at is null then
        raise exception 'this entry is still running' using errcode = 'PT409';
      elsif private.is_time_locked(old.ended_at, old.unlocked_until) then
        raise exception 'this entry is locked' using errcode = 'PT423';
      end if;
    end if;

    new := old;
    new.kind := item.kind;
    new.project_id := item.project_id;
    new.label_id := item.label_id;
    new.note := nullif(btrim(item.note), '');
    -- An hour that the clocks repeat reads the same twice, so a time that was not changed stays exact.
    if old.id is null or private.local_text(old.started_at, zone) <> to_char(item.start, 'YYYY-MM-DD"T"HH24:MI') then
      new.started_at := date_trunc('minute', item.start) at time zone zone;
    end if;
    if old.id is null or private.local_text(old.ended_at, zone) <> to_char(item."end", 'YYYY-MM-DD"T"HH24:MI') then
      new.ended_at := date_trunc('minute', item."end") at time zone zone;
    end if;
    if new.kind is null or new.kind not in ('work', 'break') then
      raise exception 'choose a project, a label or a break' using errcode = '22023';
    end if;
    if new.kind = 'break' then
      new.project_id := null; new.label_id := null; new.sharing := null; new.shared_with := '{}';
    elsif old.id is null or new.project_id is distinct from old.project_id or new.label_id is distinct from old.label_id then
      perform private.check_time_target(new.project_id, new.label_id);
    end if;
    if new.started_at is null or new.ended_at is null or new.ended_at <= new.started_at
      or new.ended_at > private.this_minute() or new.ended_at - new.started_at > interval '24 hours' then
      raise exception 'the times are not possible' using errcode = 'PT422';
    end if;
    if private.is_time_locked(new.ended_at, new.unlocked_until) then
      raise exception 'this is more than seven days ago' using errcode = 'PT423';
    end if;

    if item.id is null then
      if item.source is not null and (new.started_at < old.started_at or new.ended_at > old.ended_at) then
        raise exception 'a part cannot be outside the whole' using errcode = 'PT422';
      end if;
      new.id := gen_random_uuid();
      insert into public.time_entries (id, profile_id, shift_id, kind, project_id, label_id, started_at, ended_at, note,
        manual, edited_at, unlocked_until, sharing, shared_with)
      values (new.id, auth.uid(), coalesce(old.shift_id, gen_random_uuid()), new.kind, new.project_id, new.label_id, new.started_at,
        new.ended_at, new.note, coalesce(old.manual, true), case when old.id is not null then now() end, old.unlocked_until,
        new.sharing, coalesce(new.shared_with, '{}'))
      returning * into new;
      perform private.audit_time('time.added', null, new);
    else
      sources := sources || jsonb_build_object(old.id::text, to_jsonb(old));
      if (new.kind, new.project_id, new.label_id, new.started_at, new.ended_at)
        is distinct from (old.kind, old.project_id, old.label_id, old.started_at, old.ended_at) then
        new.edited_at := now();
        perform private.audit_time('time.edited', old, new);
      end if;
      update public.time_entries set kind = new.kind, project_id = new.project_id, label_id = new.label_id, note = new.note,
        started_at = new.started_at, ended_at = new.ended_at, edited_at = new.edited_at, sharing = new.sharing,
        shared_with = new.shared_with
      where id = old.id;
    end if;
  end loop;
  -- Reports an overlap here, and not when the request ends.
  set constraints public.time_entries_no_overlap immediate;
end
$$;

create function public.delete_time(p_entry_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  old public.time_entries;
begin
  perform private.lock_my_time();
  select * into old from public.time_entries where id = p_entry_id and profile_id = auth.uid() for update;
  if not found then
    raise exception 'this is not your entry' using errcode = '42501';
  elsif old.ended_at is null then
    raise exception 'this entry is still running' using errcode = 'PT409';
  elsif private.is_time_locked(old.ended_at, old.unlocked_until) then
    raise exception 'this entry is locked' using errcode = 'PT423';
  end if;
  delete from public.time_entries where id = old.id;
  perform private.audit_time('time.deleted', old, null);
end
$$;

-- Sharing can be changed at any time, also on a locked entry. Empty follows the person's setting.
create function public.share_time(p_entry_id uuid, p_sharing public.sharing_level default null, p_people uuid[] default '{}') returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.lock_my_time();
  update public.time_entries set sharing = p_sharing, shared_with = case when p_sharing = 'people' then p_people else '{}' end
  where id = p_entry_id and profile_id = auth.uid() and kind = 'work';
  if not found then
    raise exception 'this is not your entry' using errcode = '42501';
  end if;
end
$$;

-- Lets the person change an old project entry for another seven days. A tech lead cannot unlock their own.
create function public.unlock_time(p_entry_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  entry public.time_entries;
begin
  select * into entry from public.time_entries where id = p_entry_id and kind = 'work' for update;
  if not found or entry.project_id is null or not private.can_manage_project(entry.project_id)
    or (entry.profile_id = auth.uid() and not private.is_admin()) then
    raise exception 'you cannot unlock this entry' using errcode = '42501';
  end if;
  if private.is_time_locked(entry.ended_at, entry.unlocked_until) then
    update public.time_entries set unlocked_until = now() + interval '7 days' where id = entry.id;
    perform private.write_audit('time.unlocked', 'time', entry.id, entry.project_id, null, jsonb_build_object(
      'person', private.person_name(entry.profile_id), 'project', (select name from public.projects where id = entry.project_id),
      'start', private.local_text(entry.started_at, private.my_zone()), 'end', private.local_text(entry.ended_at, private.my_zone()),
      'timezone', private.my_zone()));
  end if;
end
$$;

-- Reading it ----------------------------------------------------------------------

create function private.check_time_range(p_from date, p_to date) returns boolean
language plpgsql immutable set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then
    raise exception 'choose a shorter range' using errcode = '22023';
  end if;
  return true;
end
$$;

-- My own time between two days in my timezone. Times are given as my clock shows them.
create function public.my_time(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with me as (
    select zone, p_from::timestamp at time zone zone as range_start, (p_to + 1)::timestamp at time zone zone as range_end
    from (select private.my_zone() as zone) as z where private.is_member() and private.check_time_range(p_from, p_to)
  ),
  entries as (
    select e.*, me.zone, until, (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'minutes', d.minutes) order by d.day), '[]')
      from private.minutes_by_day(e.started_at, until, me.zone) d where d.day between p_from and p_to) as days
    from me join public.time_entries e on e.profile_id = auth.uid() and e.started_at < me.range_end
      and (e.ended_at is null or e.ended_at > me.range_start)
    cross join lateral private.counts_until(e, me.zone) as until
  ),
  shifts as (
    select min(e.started_at) as started, case when bool_and(e.ended_at is not null) then max(e.ended_at) end as ended, me.zone
    from me join public.time_entries e on e.profile_id = auth.uid() and e.kind = 'work'
    group by e.shift_id, me.zone, me.range_start, me.range_end
    having min(e.started_at) >= me.range_start and min(e.started_at) < me.range_end
  ),
  used as (select project_id, label_id, min(started_at) as first from public.time_entries
    where profile_id = auth.uid() and kind = 'work' group by project_id, label_id)
  select jsonb_build_object(
    'timezone', zone,
    'entries', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'kind', kind, 'project_id', project_id, 'label_id', label_id, 'start', private.local_text(started_at, zone),
        'end', private.local_text(ended_at, zone), 'note', note, 'manual', manual, 'edited', edited_at is not null,
        'locked', private.is_time_locked(ended_at, unlocked_until), 'sharing', sharing, 'shared_with', shared_with, 'days', days)
      order by started_at) from entries), '[]'),
    'shifts', coalesce((select jsonb_agg(jsonb_build_object('start', private.local_text(started, zone), 'end', private.local_text(ended, zone))
      order by started) from shifts), '[]'),
    -- Everything ever used, oldest first, so that each keeps its colour in every range.
    'things', coalesce((select jsonb_agg(jsonb_build_object('project_id', u.project_id, 'label_id', u.label_id, 'name', coalesce(p.name, l.name))
      order by u.first) from used u left join public.projects p on p.id = u.project_id left join public.time_labels l on l.id = u.label_id), '[]'))
  from me
$$;

-- Finished time on the projects the person asking can view, by each project's own days.
create function public.project_time(p_from date, p_to date, p_project_id uuid default null) returns jsonb
language sql stable set search_path = ''
as $$
  with scope as (
    select id, name, timezone from public.projects
    where private.sees_projects() and private.check_time_range(p_from, p_to) and (p_project_id is null or id = p_project_id)
  ),
  entries as (
    select e.profile_id, e.project_id, e.started_at, e.ended_at, s.timezone from scope s join public.time_entries e on e.project_id = s.id and e.kind = 'work' and e.ended_at is not null
  ),
  days as (
    select e.profile_id, e.project_id, d.day, sum(d.minutes) as minutes
    from entries e cross join lateral private.minutes_by_day(e.started_at, e.ended_at, e.timezone) d
    where e.started_at < (p_to + 2)::timestamp at time zone 'UTC' and e.ended_at > (p_from - 1)::timestamp at time zone 'UTC'
      and d.day between p_from and p_to
    group by e.profile_id, e.project_id, d.day
  )
  select jsonb_build_object(
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', profile_id, 'name', private.person_name(profile_id)) order by first)
      from (select profile_id, min(started_at) as first from entries group by profile_id) as p), '[]'),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by first)
      from (select project_id, min(started_at) as first from entries group by project_id) as p join scope s on s.id = project_id), '[]'),
    'days', coalesce((select jsonb_agg(jsonb_build_object('person', profile_id, 'project', project_id, 'day', day, 'minutes', minutes)
      order by day) from days), '[]'))
$$;

-- The entries behind those totals, for one person or everyone.
create function public.project_time_entries(p_from date, p_to date, p_project_id uuid default null, p_person_id uuid default null)
returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'person_id', e.profile_id, 'person', private.person_name(e.profile_id), 'project_id', p.id, 'project', p.name,
      'start', private.local_text(e.started_at, p.timezone), 'end', private.local_text(e.ended_at, p.timezone), 'timezone', p.timezone,
      'minutes', (extract(epoch from e.ended_at - e.started_at) / 60)::integer, 'note', e.note, 'manual', e.manual,
      'edited', e.edited_at is not null, 'locked', private.is_time_locked(e.ended_at, e.unlocked_until),
      'unlocked', e.ended_at < now() - interval '7 days' and e.unlocked_until > now(),
      'own', e.profile_id = auth.uid())
    order by e.started_at desc), '[]')
  from public.projects p
  join public.time_entries e on e.project_id = p.id and e.kind = 'work' and e.ended_at is not null
  where private.sees_projects() and private.check_time_range(p_from, p_to)
    and (p_project_id is null or p.id = p_project_id) and (p_person_id is null or e.profile_id = p_person_id)
    and e.started_at < (p_to + 1)::timestamp at time zone p.timezone and e.ended_at > p_from::timestamp at time zone p.timezone
$$;

-- What colleagues share with me, by my own days. A label's name is never part of it.
create function public.shared_time(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'person', private.person_name(e.profile_id), 'project', p.name, 'start', private.local_text(e.started_at, zone),
      'end', private.local_text(e.ended_at, zone), 'minutes', (extract(epoch from e.ended_at - e.started_at) / 60)::integer, 'note', e.note)
    order by e.started_at desc), '[]')
  from (select private.my_zone() as zone where private.is_member() and private.check_time_range(p_from, p_to)) as me
  join public.time_entries e on e.profile_id <> auth.uid() and e.kind = 'work' and e.ended_at is not null
    and e.started_at < (p_to + 1)::timestamp at time zone zone and e.ended_at > p_from::timestamp at time zone zone
  left join public.projects p on p.id = e.project_id
  where private.is_shared(e.profile_id, 'time', e.sharing, e.shared_with)
$$;

-- One person's finished time on the project in one week, for their weekly report.
create function public.report_minutes(p_employee_id uuid, p_week date) returns integer
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select sum(d.minutes) from public.profiles a
    join public.time_entries e on e.profile_id = a.id and e.project_id = p.id and e.kind = 'work' and e.ended_at is not null
    cross join lateral private.minutes_by_day(e.started_at, e.ended_at, p.timezone) d
    where (a.id = person.profile_id or (person.profile_id is null and a.email = person.email)) and d.day between p_week and p_week + 6), 0)::integer
  from public.employees person join public.projects p on p.id = person.project_id
  where person.id = p_employee_id and (private.is_own_record(person.id) or private.can_view_project(p.id))
$$;

-- Who may call what ---------------------------------------------------------------

revoke execute on function
  private.is_member(), private.person_name(uuid), private.is_in_team_of(uuid), private.is_shared(uuid, text, public.sharing_level, uuid[]),
  private.limit_labels(), private.this_minute(), private.my_zone(), private.clock_limit(timestamptz, text),
  private.is_time_locked(timestamptz, timestamptz), private.minutes_by_day(timestamptz, timestamptz, text),
  private.local_text(timestamptz, text), private.counts_until(public.time_entries, text), private.check_time_target(uuid, uuid),
  private.audit_time(text, public.time_entries, public.time_entries), private.lock_my_time(), private.my_running_entry(),
  private.is_forgotten(public.time_entries), private.continue_with(text, uuid, uuid), private.end_shift(uuid, timestamptz),
  private.check_time_range(date, date),
  public.people_to_share_with(), public.clock_in(uuid, uuid), public.switch_work(uuid, uuid), public.start_break(),
  public.end_break(uuid, uuid), public.set_clock_note(text), public.clock_out(), public.answer_forgotten_clock(timestamp),
  public.my_clock(), public.save_time(jsonb), public.delete_time(uuid), public.share_time(uuid, public.sharing_level, uuid[]),
  public.unlock_time(uuid), public.my_time(date, date), public.project_time(date, date, uuid),
  public.project_time_entries(date, date, uuid, uuid), public.shared_time(date, date), public.report_minutes(uuid, date)
from public, anon, authenticated;
grant execute on function
  -- Used by policies and by the functions that run as the person asking.
  private.is_member(), private.person_name(uuid), private.is_shared(uuid, text, public.sharing_level, uuid[]),
  private.is_time_locked(timestamptz, timestamptz), private.minutes_by_day(timestamptz, timestamptz, text),
  private.local_text(timestamptz, text), private.check_time_range(date, date),
  public.people_to_share_with(), public.clock_in(uuid, uuid), public.switch_work(uuid, uuid), public.start_break(),
  public.end_break(uuid, uuid), public.set_clock_note(text), public.clock_out(), public.answer_forgotten_clock(timestamp),
  public.my_clock(), public.save_time(jsonb), public.delete_time(uuid), public.share_time(uuid, public.sharing_level, uuid[]),
  public.unlock_time(uuid), public.my_time(date, date), public.project_time(date, date, uuid),
  public.project_time_entries(date, date, uuid, uuid), public.shared_time(date, date), public.report_minutes(uuid, date)
to authenticated;
