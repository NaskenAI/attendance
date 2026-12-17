-- To-dos for everyone with an account, and a timeline of what each person may see.

-- To-dos --------------------------------------------------------------------------

alter table public.sharing_settings drop constraint sharing_settings_kind_check;
alter table public.sharing_settings add constraint sharing_settings_kind_check check (kind in ('time', 'to_do'));

create table public.to_dos (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null check (title = btrim(title) and char_length(title) between 1 and 200),
  notes text check (char_length(notes) between 1 and 2000),
  due_on date,
  project_id uuid references public.projects (id) on delete set null,
  done boolean not null default false,
  done_at timestamptz,
  -- Empty: the person's own setting.
  sharing public.sharing_level,
  shared_with uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  constraint to_dos_people_check
    check (cardinality(shared_with) <= 50 and (sharing is not distinct from 'people') = (cardinality(shared_with) > 0))
);
create index to_dos_person_idx on public.to_dos (profile_id);
create index to_dos_project_idx on public.to_dos (project_id);
create index to_dos_due_idx on public.to_dos (due_on);

create function private.prepare_to_do() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.project_id is not null and (tg_op = 'INSERT' or new.project_id is distinct from old.project_id) then
    perform private.check_time_target(new.project_id, null);
  end if;
  new.done_at := case when not new.done then null when tg_op = 'UPDATE' and old.done then old.done_at else now() end;
  return new;
end
$$;
create trigger prepare_to_do before insert or update of project_id, done on public.to_dos
  for each row execute function private.prepare_to_do();

alter table public.to_dos enable row level security;
revoke all on public.to_dos from anon, authenticated;
-- Whom a to-do is shared with is for its owner only, who reads it through my_to_dos.
grant select (id, profile_id, title, notes, due_on, project_id, done, done_at, created_at),
  insert (title, notes, due_on, project_id, sharing, shared_with),
  update (title, notes, due_on, project_id, done, sharing, shared_with),
  delete on public.to_dos to authenticated;
create policy "people manage their own to-dos" on public.to_dos for all to authenticated
  using (profile_id = (select auth.uid()) and (select private.is_member()))
  with check (profile_id = (select auth.uid()) and (select private.is_member()));
create policy "people read to-dos that are shared with them" on public.to_dos for select to authenticated
  using (private.is_shared(profile_id, 'to_do', sharing, shared_with));

-- Everything not done, and the latest that is.
create function public.my_to_dos() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'notes', t.notes, 'due_on', t.due_on,
      'project_id', t.project_id, 'project', p.name, 'done', t.done, 'sharing', t.sharing, 'shared_with', t.shared_with)
    order by t.done, t.done_at desc, t.due_on nulls last, t.created_at), '[]')
  from (
    select *, row_number() over (partition by done order by done_at desc) as place from public.to_dos
    where profile_id = auth.uid() and private.is_member()
  ) as t
  left join public.projects p on p.id = t.project_id
  where not t.done or t.place <= 100
$$;

create function public.shared_to_dos() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'person', private.person_name(t.profile_id), 'title', t.title,
      'notes', t.notes, 'due_on', t.due_on, 'project', p.name, 'done', t.done)
    order by t.done, t.due_on nulls last, t.created_at), '[]')
  from public.to_dos t
  left join public.projects p on p.id = t.project_id
  where t.profile_id <> auth.uid() and (not t.done or t.done_at > now() - interval '30 days')
    and private.is_shared(t.profile_id, 'to_do', t.sharing, t.shared_with)
$$;

-- The same list as before. "materialized" works out each name once, and not every time it is compared.
create or replace function public.people_to_share_with() returns table (id uuid, name text)
language sql stable security definer set search_path = ''
as $$
  with people as materialized (
    select p.id, p.email, private.person_name(p.id) as name from public.profiles p
    where (select private.is_member()) and p.id <> auth.uid() and (p.role in ('super_admin', 'admin')
      or p.role = 'employee' and exists (select 1 from public.employees e where e.profile_id = p.id and e.status = 'active'))
  )
  select id, case when count(*) over (partition by lower(name)) > 1 and name <> email then name || ' (' || email || ')' else name end
  from people order by lower(name), email
$$;

-- The timeline --------------------------------------------------------------------

create index time_entries_started_idx on public.time_entries (started_at);

/*
 * What happens between two days in my timezone: my own items, what others share with
 * me, time on projects I can view, and the meetings and report due dates of my projects.
 * An item has a start (and an end, unless it is running or a meeting) or only a day.
 */
create function public.timeline(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with me as (
    select auth.uid() as id, zone, p_from::timestamp at time zone zone as range_start, (p_to + 1)::timestamp at time zone zone as range_end,
      (select e.start_date from public.employees e where e.id = private.my_employee_id()) as joined
    from (select private.my_zone() as zone) as z
    where private.is_member() and private.check_time_range(p_from, p_to) and p_to - p_from <= 45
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
      null::date as day, e.note, case when e.profile_id = me.id then l.name end as title,
      case when e.kind = 'break' then 'break' when e.ended_at is null then 'running' end as status, null::text as link
    from me join public.time_entries e on e.started_at < me.range_end and e.started_at > me.range_start - interval '1 day'
      and coalesce(e.ended_at, now()) > me.range_start
    left join public.projects p on p.id = e.project_id
    left join public.time_labels l on l.id = e.label_id
    cross join lateral (select private.clock_limit(min(s.started_at), me.zone) as at
      from public.time_entries s where s.shift_id = e.shift_id and s.profile_id = e.profile_id) as stops
    where e.profile_id = me.id or e.kind = 'work' and e.ended_at is not null
      and (e.project_id in (select id from viewable) or private.is_shared(e.profile_id, 'time', e.sharing, e.shared_with))
    union all
    select 'to_do', t.id::text, t.profile_id, t.project_id, p.name, null, null, t.due_on, t.notes, t.title,
      case when t.done then 'done' end, case when t.profile_id = me.id then '/to-dos' end
    from me join public.to_dos t on t.due_on between p_from and p_to
    left join public.projects p on p.id = t.project_id
    where t.profile_id = me.id or private.is_shared(t.profile_id, 'to_do', t.sharing, t.shared_with)
    union all
    select 'meeting', coalesce(m.id::text, m.project_id || ' ' || m.day), null, m.project_id, m.name, at.start_at, null, null, null, null,
      m.status, case when m.can_view then coalesce('/meetings/' || m.id, '/projects/' || m.project_id) else '/my/attendance' end
    from me cross join meetings m
    cross join lateral (select (m.day + m.start_time) at time zone m.timezone as start_at) as at
    where at.start_at >= me.range_start and at.start_at < me.range_end and (m.can_view or m.day >= me.joined)
    union all
    select 'report', w.id || ' ' || w.week_start, null, w.id, w.name, null, null, w.due_on, null, null,
      case when w.mine then coalesce(r.status, 'due') else 'team' end,
      case when not w.mine then '/projects/' || w.id || '/weekly-reports' when r.status is not null then '/my/reports/' || w.week_start end
    from weeks w left join private.my_weeks() r on w.mine and r.week_start = w.week_start
    where w.due_on between p_from and p_to
  )
  select jsonb_build_object('timezone', me.zone, 'items', coalesce((
    select jsonb_agg(jsonb_build_object('kind', i.kind, 'id', i.id, 'own', i.profile_id is not distinct from me.id,
        'person_id', nullif(i.profile_id, me.id), 'person', case when i.profile_id <> me.id then private.person_name(i.profile_id) end,
        'project_id', i.project_id, 'project', i.project, 'title', i.title, 'start', private.local_text(i.start_at, me.zone),
        'end', private.local_text(i.end_at, me.zone), 'day', i.day, 'note', i.note, 'status', i.status, 'link', i.link)
      order by i.start_at nulls first, i.day, i.kind, i.id)
    from items i), '[]'))
  from me
$$;

-- Who may call what ---------------------------------------------------------------

revoke execute on function private.prepare_to_do(), public.my_to_dos(), public.shared_to_dos(), public.timeline(date, date)
from public, anon, authenticated;
grant execute on function public.my_to_dos(), public.shared_to_dos(), public.timeline(date, date) to authenticated;
