-- Work items (asks), blockers, escalation and Catch-up. Separate from to-dos, which stay personal.
-- Nothing here is ever deleted: every change is an event.

-- How many working days, Monday to Friday, a new item has by default.
alter table public.projects add column work_due_days smallint not null default 2 check (work_due_days between 1 and 30);

-- In a project now: an active employee on it, or anyone with access to it (managers, tech leads, the owner). Leavers
-- are out from the day after their last working day, as everywhere else.
create function private.works_on(p_project_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.project_level(auth.uid(), p_project_id) is not null
    or exists (select 1 from public.employees e where e.id = private.my_employee_id() and e.project_id = p_project_id)
$$;

-- The project's managers (any access) and the owner, who overdue items are escalated to. Not tech leads.
create function private.is_escalation_target(p_profile_id uuid, p_project_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_profile_id and (p.left_on is null or p.left_on >= private.org_today())
      and (p.role = 'super_admin'
        or p.role = 'admin' and exists (select 1 from public.project_access a where a.profile_id = p.id and a.project_id = p_project_id)))
$$;

-- Monday to Friday after the given day.
create function private.add_working_days(p_from date, p_days integer) returns date
language plpgsql immutable set search_path = ''
as $$
declare
  day date := p_from;
  left_to_add integer := p_days;
begin
  while left_to_add > 0 loop
    day := day + 1;
    if extract(isodow from day) < 6 then
      left_to_add := left_to_add - 1;
    end if;
  end loop;
  return day;
end
$$;

-- Who can be asked: the project's active employees with an account, anyone with access to it, and the owner.
create function private.is_assignable(p_profile_id uuid, p_project_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = p_profile_id and p.role = 'super_admin')
    or private.project_level(p_profile_id, p_project_id) is not null
    or exists (
      select 1 from public.employees e join public.profiles p on p.id = e.profile_id
      where e.profile_id = p_profile_id and e.project_id = p_project_id and p.role = 'employee' and e.status = 'active'
        and e.moved_to is null and (e.left_on is null or e.left_on >= private.project_today(e.project_id)))
$$;

create table public.blockers (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  raised_by uuid not null references public.profiles (id),
  what text not null check (what = btrim(what) and char_length(what) between 1 and 200),
  why text not null check (why = btrim(why) and char_length(why) between 1 and 2000),
  -- Who can unblock it, if known.
  unblocker_id uuid references public.profiles (id),
  -- The work item it blocks, if any. Added below, once work_items exists.
  blocked_item_id uuid,
  taken_by uuid references public.profiles (id),
  taken_at timestamptz,
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id),
  resolution_note text check (char_length(resolution_note) between 1 and 2000),
  created_at timestamptz not null default now(),
  constraint blockers_taken_check check ((taken_by is null) = (taken_at is null)),
  constraint blockers_resolved_check check ((resolved_at is null) = (resolved_by is null))
);
create index blockers_project_idx on public.blockers (project_id, created_at desc);

create table public.work_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  title text not null check (title = btrim(title) and char_length(title) between 1 and 200),
  details text check (char_length(details) between 1 and 4000),
  created_by uuid not null references public.profiles (id),
  assignee_id uuid not null references public.profiles (id),
  due_on date not null,
  state text not null default 'open' check (state in ('open', 'in_progress', 'done', 'declined', 'cancelled')),
  decline_reason text check (char_length(decline_reason) between 1 and 2000),
  -- Made by "I'm on it": done resolves this blocker.
  blocker_id uuid references public.blockers (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  constraint work_items_declined_check check ((state = 'declined') = (decline_reason is not null)),
  constraint work_items_closed_check check ((state in ('done', 'declined', 'cancelled')) = (closed_at is not null))
);
create index work_items_project_idx on public.work_items (project_id, created_at desc);
create index work_items_assignee_idx on public.work_items (assignee_id) where state in ('open', 'in_progress');
create index work_items_creator_idx on public.work_items (created_by) where state in ('open', 'in_progress');
alter table public.blockers add constraint blockers_blocked_item_fkey foreign key (blocked_item_id) references public.work_items (id);

create table public.work_item_events (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.work_items (id) on delete cascade,
  -- Empty for the daily job.
  actor_id uuid references public.profiles (id),
  kind text not null check (kind in ('created', 'update', 'state', 'reassigned', 'cancelled', 'escalated', 'returned')),
  state text check (state in ('open', 'in_progress', 'done', 'declined', 'cancelled')),
  assignee_id uuid references public.profiles (id),
  note text check (char_length(note) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index work_item_events_item_idx on public.work_item_events (item_id, created_at);
create index work_item_events_created_idx on public.work_item_events (created_at);
-- Escalated once per item, whatever runs the job.
create unique index work_item_events_escalated_key on public.work_item_events (item_id) where kind = 'escalated';

create table public.blocker_events (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references public.blockers (id) on delete cascade,
  actor_id uuid references public.profiles (id),
  kind text not null check (kind in ('raised', 'taken', 'released', 'resolved', 'reopened')),
  note text check (char_length(note) between 1 and 2000),
  item_id uuid references public.work_items (id),
  created_at timestamptz not null default now()
);
create index blocker_events_blocker_idx on public.blocker_events (blocker_id, created_at);
create index blocker_events_created_idx on public.blocker_events (created_at);

-- When each person last pressed "Mark as caught up".
create table public.catch_up_marks (
  profile_id uuid primary key references public.profiles (id) on delete cascade default auth.uid(),
  caught_up_at timestamptz not null default now()
);

-- Who sees an item: its creator, its assignee, people who can edit the project, and managers and the owner in the
-- projects they can see. Always only while they are in the project.
create function private.can_see_work_item(p_item public.work_items) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.works_on(p_item.project_id) and (
    p_item.created_by = auth.uid() or p_item.assignee_id = auth.uid()
    or private.can_manage_project(p_item.project_id)
    or private.is_admin() and private.can_view_project(p_item.project_id))
$$;

alter table public.work_items enable row level security;
alter table public.work_item_events enable row level security;
alter table public.blockers enable row level security;
alter table public.blocker_events enable row level security;
alter table public.catch_up_marks enable row level security;

revoke all on public.work_items, public.work_item_events, public.blockers, public.blocker_events, public.catch_up_marks from anon, authenticated;
grant select on public.work_items, public.work_item_events, public.blockers, public.blocker_events, public.catch_up_marks to authenticated;

create policy "people see the items they may" on public.work_items for select to authenticated
  using (private.can_see_work_item(work_items));
create policy "people see the history of items they may see" on public.work_item_events for select to authenticated
  using (exists (select 1 from public.work_items i where i.id = item_id and private.can_see_work_item(i)));
create policy "everyone in a project sees its blockers" on public.blockers for select to authenticated
  using (private.works_on(project_id));
create policy "everyone in a project sees its blockers' history" on public.blocker_events for select to authenticated
  using (exists (select 1 from public.blockers b where b.id = blocker_id and private.works_on(b.project_id)));
create policy "people see their own catch-up mark" on public.catch_up_marks for select to authenticated
  using (profile_id = auth.uid());

-- An item as the pages show it. Overdue is worked out when read, in the project's timezone.
create function private.work_item_json(p_item public.work_items) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_item.id,
    'project_id', p_item.project_id,
    'project', p.name,
    'title', p_item.title,
    'details', p_item.details,
    'created_by', p_item.created_by,
    'creator', private.person_name(p_item.created_by),
    'assignee_id', p_item.assignee_id,
    'assignee', private.person_name(p_item.assignee_id),
    'due_on', p_item.due_on,
    'state', p_item.state,
    'decline_reason', p_item.decline_reason,
    'blocker_id', p_item.blocker_id,
    'created_at', p_item.created_at,
    'updated_at', p_item.updated_at,
    'closed_at', p_item.closed_at,
    'overdue', p_item.state in ('open', 'in_progress') and p_item.due_on < today,
    'days_overdue', case when p_item.state in ('open', 'in_progress') and p_item.due_on < today then today - p_item.due_on end)
  from public.projects p, lateral (select private.project_today(p.id) as today) t
  where p.id = p_item.project_id
$$;

create function private.blocker_json(p_blocker public.blockers) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_blocker.id,
    'project_id', p_blocker.project_id,
    'project', p.name,
    'what', p_blocker.what,
    'why', p_blocker.why,
    'raised_by', p_blocker.raised_by,
    'raiser', private.person_name(p_blocker.raised_by),
    'unblocker_id', p_blocker.unblocker_id,
    'unblocker', private.person_name(p_blocker.unblocker_id),
    'blocked_item_id', p_blocker.blocked_item_id,
    'blocked_item', (select i.title from public.work_items i where i.id = p_blocker.blocked_item_id and private.can_see_work_item(i)),
    'taken_by', p_blocker.taken_by,
    'taker', private.person_name(p_blocker.taken_by),
    'taken_at', p_blocker.taken_at,
    'resolved_at', p_blocker.resolved_at,
    'resolver', private.person_name(p_blocker.resolved_by),
    'resolution_note', p_blocker.resolution_note,
    'created_at', p_blocker.created_at)
  from public.projects p where p.id = p_blocker.project_id
$$;

create function private.work_event(p_item_id uuid, p_kind text, p_state text, p_assignee uuid, p_note text) returns void
language sql security definer set search_path = ''
as $$
  insert into public.work_item_events (item_id, actor_id, kind, state, assignee_id, note)
  values (p_item_id, auth.uid(), p_kind, p_state, p_assignee, nullif(btrim(p_note), ''))
$$;

create function private.blocker_event(p_blocker_id uuid, p_kind text, p_note text, p_item_id uuid) returns void
language sql security definer set search_path = ''
as $$
  insert into public.blocker_events (blocker_id, actor_id, kind, note, item_id)
  values (p_blocker_id, auth.uid(), p_kind, nullif(btrim(p_note), ''), p_item_id)
$$;

-- Projects the viewer can create items and blockers in, with their default due dates.
create function public.my_work_projects() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'name', p.name,
    'default_due_on', private.add_working_days(private.project_today(p.id), p.work_due_days)) order by p.name), '[]'::jsonb)
  from public.projects p where not p.archived and private.works_on(p.id)
$$;

create function public.assignable_people(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.works_on(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'name', private.person_name(p.id)) order by lower(private.person_name(p.id)))
    from public.profiles p where private.is_assignable(p.id, p_project_id)
  ), '[]'::jsonb);
end
$$;

create function public.set_work_due_days(p_project_id uuid, p_days integer) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.can_manage_project(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_days is null or p_days not between 1 and 30 then
    raise exception 'Days out of range' using errcode = 'PT422';
  end if;
  update public.projects set work_due_days = p_days where id = p_project_id;
end
$$;

-- Makes an item, linked to a blocker only when take_blocker makes it: callers never choose the blocker, so finishing an
-- item resolves only a blocker its assignee took through "I'm on it".
create function private.new_work_item(
  p_project_id uuid, p_title text, p_details text, p_assignee_id uuid, p_due_on date, p_blocker_id uuid
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  project public.projects;
  item_id uuid;
begin
  select * into project from public.projects where id = p_project_id;
  if project.id is null or not private.works_on(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if project.archived then
    raise exception 'Project is archived' using errcode = 'PT409';
  end if;
  if not private.is_assignable(p_assignee_id, p_project_id) then
    raise exception 'Cannot be asked here' using errcode = 'PT422';
  end if;
  if p_due_on is not null and p_due_on < private.project_today(p_project_id) then
    raise exception 'Due date in the past' using errcode = 'PT422';
  end if;
  insert into public.work_items (project_id, title, details, created_by, assignee_id, due_on, blocker_id)
  values (p_project_id, btrim(p_title), nullif(btrim(p_details), ''), auth.uid(), p_assignee_id,
    coalesce(p_due_on, private.add_working_days(private.project_today(p_project_id), project.work_due_days)), p_blocker_id)
  returning id into item_id;
  perform private.work_event(item_id, 'created', 'open', p_assignee_id, null);
  return item_id;
end
$$;

create function public.create_work_item(
  p_project_id uuid, p_title text, p_details text, p_assignee_id uuid, p_due_on date default null
) returns uuid
language sql security definer set search_path = ''
as $$
  select private.new_work_item(p_project_id, p_title, p_details, p_assignee_id, p_due_on, null);
$$;

-- Locks the item the caller may see, or says it isn't there.
create function private.lock_work_item(p_item_id uuid) returns public.work_items
language plpgsql security definer set search_path = ''
as $$
declare
  item public.work_items;
begin
  select * into item from public.work_items where id = p_item_id for update;
  if item.id is null or not private.can_see_work_item(item) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return item;
end
$$;

create function public.add_work_update(p_item_id uuid, p_note text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  item public.work_items := private.lock_work_item(p_item_id);
begin
  if auth.uid() not in (item.created_by, item.assignee_id) then
    raise exception 'Only the creator and the assignee add updates' using errcode = '42501';
  end if;
  if nullif(btrim(p_note), '') is null or char_length(p_note) > 2000 then
    raise exception 'Write an update' using errcode = 'PT422';
  end if;
  update public.work_items set updated_at = now() where id = item.id;
  perform private.work_event(item.id, 'update', null, null, p_note);
end
$$;

-- Finishing an "I'm on it" item resolves its blocker; giving it up lets someone else take the blocker.
create function private.after_work_state(p_item public.work_items, p_state text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_item.blocker_id is null then
    return;
  end if;
  if p_state = 'done' then
    update public.blockers set resolved_at = now(), resolved_by = auth.uid(), resolution_note = 'Resolved by finishing ' || p_item.title
    where id = p_item.blocker_id and resolved_at is null;
    if found then
      perform private.blocker_event(p_item.blocker_id, 'resolved', 'Resolved by finishing the linked work item', p_item.id);
    end if;
  elsif p_state in ('declined', 'cancelled') then
    update public.blockers set taken_by = null, taken_at = null
    where id = p_item.blocker_id and resolved_at is null and taken_by = p_item.assignee_id;
    if found then
      perform private.blocker_event(p_item.blocker_id, 'released', null, p_item.id);
    end if;
  end if;
end
$$;

-- The assignee changes the state. Declining needs a reason.
create function public.set_work_state(p_item_id uuid, p_state text, p_note text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  item public.work_items := private.lock_work_item(p_item_id);
begin
  if auth.uid() is distinct from item.assignee_id then
    raise exception 'Only the assignee changes the state' using errcode = '42501';
  end if;
  if item.state = 'cancelled' then
    raise exception 'Cancelled' using errcode = 'PT409';
  end if;
  if p_state not in ('open', 'in_progress', 'done', 'declined') then
    raise exception 'Unknown state' using errcode = 'PT422';
  end if;
  if p_state = 'declined' and (nullif(btrim(p_note), '') is null or char_length(p_note) > 2000) then
    raise exception 'Give a reason' using errcode = 'PT422';
  end if;
  if p_state = item.state then
    return;
  end if;
  update public.work_items set
    state = p_state,
    decline_reason = case when p_state = 'declined' then btrim(p_note) end,
    closed_at = case when p_state in ('done', 'declined') then now() end,
    updated_at = now()
  where id = item.id;
  perform private.work_event(item.id, 'state', p_state, null, p_note);
  perform private.after_work_state(item, p_state);
end
$$;

-- The creator, or someone who can edit the project (for a creator who left), gives it to someone else.
create function public.reassign_work_item(p_item_id uuid, p_assignee_id uuid, p_note text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  item public.work_items := private.lock_work_item(p_item_id);
begin
  if auth.uid() is distinct from item.created_by and not private.can_manage_project(item.project_id) then
    raise exception 'Only the creator reassigns' using errcode = '42501';
  end if;
  if item.state not in ('open', 'in_progress') then
    raise exception 'Not open' using errcode = 'PT409';
  end if;
  if not private.is_assignable(p_assignee_id, item.project_id) then
    raise exception 'Cannot be asked here' using errcode = 'PT422';
  end if;
  if p_assignee_id = item.assignee_id then
    return;
  end if;
  update public.work_items set assignee_id = p_assignee_id, state = 'open', updated_at = now() where id = item.id;
  perform private.work_event(item.id, 'reassigned', 'open', p_assignee_id, p_note);
  -- An "I'm on it" item takes its blocker with it: the new assignee is now the one on it.
  if item.blocker_id is not null then
    update public.blockers set taken_by = p_assignee_id, taken_at = now()
    where id = item.blocker_id and resolved_at is null and taken_by = item.assignee_id;
    if found then
      perform private.blocker_event(item.blocker_id, 'taken', null, item.id);
    end if;
  end if;
end
$$;

create function public.cancel_work_item(p_item_id uuid, p_note text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  item public.work_items := private.lock_work_item(p_item_id);
begin
  if auth.uid() is distinct from item.created_by and not private.can_manage_project(item.project_id) then
    raise exception 'Only the creator cancels' using errcode = '42501';
  end if;
  if item.state not in ('open', 'in_progress') then
    raise exception 'Not open' using errcode = 'PT409';
  end if;
  update public.work_items set state = 'cancelled', closed_at = now(), updated_at = now() where id = item.id;
  perform private.work_event(item.id, 'cancelled', 'cancelled', null, p_note);
  perform private.after_work_state(item, 'cancelled');
end
$$;

create function public.raise_blocker(p_project_id uuid, p_what text, p_why text, p_unblocker_id uuid default null, p_item_id uuid default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  blocker_id uuid;
begin
  if not private.works_on(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if (select archived from public.projects where id = p_project_id) then
    raise exception 'Project is archived' using errcode = 'PT409';
  end if;
  if p_unblocker_id is not null and not private.is_assignable(p_unblocker_id, p_project_id) then
    raise exception 'Not in this project' using errcode = 'PT422';
  end if;
  if p_item_id is not null and not exists (
    select 1 from public.work_items i where i.id = p_item_id and i.project_id = p_project_id and private.can_see_work_item(i)) then
    raise exception 'Unknown work item' using errcode = 'PT422';
  end if;
  insert into public.blockers (project_id, raised_by, what, why, unblocker_id, blocked_item_id)
  values (p_project_id, auth.uid(), btrim(p_what), btrim(p_why), p_unblocker_id, p_item_id)
  returning id into blocker_id;
  perform private.blocker_event(blocker_id, 'raised', null, null);
  return blocker_id;
end
$$;

create function private.lock_blocker(p_blocker_id uuid) returns public.blockers
language plpgsql security definer set search_path = ''
as $$
declare
  blocker public.blockers;
begin
  select * into blocker from public.blockers where id = p_blocker_id for update;
  if blocker.id is null or not private.works_on(blocker.project_id) then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  return blocker;
end
$$;

-- "I'm on it": the blocker shows who, and they get a work item linked to it.
create function public.take_blocker(p_blocker_id uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  blocker public.blockers := private.lock_blocker(p_blocker_id);
  item_id uuid;
begin
  if blocker.resolved_at is not null or blocker.taken_by is not null then
    raise exception 'Already taken or resolved' using errcode = 'PT409';
  end if;
  if not private.is_assignable(auth.uid(), blocker.project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  item_id := private.new_work_item(blocker.project_id, left('Unblock: ' || blocker.what, 200), blocker.why, auth.uid(), null, blocker.id);
  update public.blockers set taken_by = auth.uid(), taken_at = now() where id = blocker.id;
  perform private.blocker_event(blocker.id, 'taken', null, item_id);
  return item_id;
end
$$;

-- The person who raised it, or a manager of the project, resolves or reopens it with a note.
create function public.resolve_blocker(p_blocker_id uuid, p_note text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  blocker public.blockers := private.lock_blocker(p_blocker_id);
begin
  if auth.uid() is distinct from blocker.raised_by and not private.can_manage_project(blocker.project_id)
    and not (private.is_admin() and private.can_view_project(blocker.project_id)) then
    raise exception 'Only the person who raised it or a manager' using errcode = '42501';
  end if;
  if blocker.resolved_at is not null then
    raise exception 'Already resolved' using errcode = 'PT409';
  end if;
  if nullif(btrim(p_note), '') is null or char_length(p_note) > 2000 then
    raise exception 'Write a note' using errcode = 'PT422';
  end if;
  update public.blockers set resolved_at = now(), resolved_by = auth.uid(), resolution_note = btrim(p_note) where id = blocker.id;
  perform private.blocker_event(blocker.id, 'resolved', p_note, null);
end
$$;

create function public.reopen_blocker(p_blocker_id uuid, p_note text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  blocker public.blockers := private.lock_blocker(p_blocker_id);
begin
  if auth.uid() is distinct from blocker.raised_by and not private.can_manage_project(blocker.project_id)
    and not (private.is_admin() and private.can_view_project(blocker.project_id)) then
    raise exception 'Only the person who raised it or a manager' using errcode = '42501';
  end if;
  if blocker.resolved_at is null then
    raise exception 'Not resolved' using errcode = 'PT409';
  end if;
  if nullif(btrim(p_note), '') is null or char_length(p_note) > 2000 then
    raise exception 'Write a note' using errcode = 'PT422';
  end if;
  -- Whoever was on it is no longer.
  update public.blockers set resolved_at = null, resolved_by = null, resolution_note = null, taken_by = null, taken_at = null
  where id = blocker.id;
  perform private.blocker_event(blocker.id, 'reopened', p_note, null);
end
$$;

-- One item with its history, and what the viewer may do with it.
create function public.work_item(p_item_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  item public.work_items;
begin
  select * into item from public.work_items where id = p_item_id;
  if item.id is null or not private.can_see_work_item(item) then
    return null;
  end if;
  return private.work_item_json(item) || jsonb_build_object(
    'can_update', auth.uid() in (item.created_by, item.assignee_id),
    'can_change_state', auth.uid() = item.assignee_id and item.state <> 'cancelled',
    'can_reassign', item.state in ('open', 'in_progress') and (auth.uid() = item.created_by or private.can_manage_project(item.project_id)),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'at', e.created_at, 'kind', e.kind, 'state', e.state, 'note', e.note,
        'actor', coalesce(private.person_name(e.actor_id), 'The daily check'),
        'assignee', private.person_name(e.assignee_id)) order by e.created_at, e.id)
      from public.work_item_events e where e.item_id = item.id), '[]'::jsonb));
end
$$;

create function public.blocker(p_blocker_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  blocker public.blockers;
begin
  select * into blocker from public.blockers where id = p_blocker_id;
  if blocker.id is null or not private.works_on(blocker.project_id) then
    return null;
  end if;
  return private.blocker_json(blocker) || jsonb_build_object(
    'can_take', blocker.resolved_at is null and blocker.taken_by is null and private.is_assignable(auth.uid(), blocker.project_id),
    'can_resolve', auth.uid() = blocker.raised_by or private.can_manage_project(blocker.project_id)
      or private.is_admin() and private.can_view_project(blocker.project_id),
    'taken_item_id', (select e.item_id from public.blocker_events e where e.blocker_id = blocker.id and e.kind = 'taken'
      order by e.created_at desc limit 1),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('at', e.created_at, 'kind', e.kind, 'note', e.note, 'actor', private.person_name(e.actor_id))
        order by e.created_at, e.id)
      from public.blocker_events e where e.blocker_id = blocker.id), '[]'::jsonb));
end
$$;

-- Overdue items escalated to the viewer: in projects where they are a manager, or anywhere for the owner.
create function private.escalated_to_me() returns setof public.work_items
language sql stable security definer set search_path = ''
as $$
  select i.* from public.work_items i
  where i.state in ('open', 'in_progress') and i.due_on < private.project_today(i.project_id)
    and private.is_escalation_target(auth.uid(), i.project_id)
$$;

-- "My work": only what is assigned or escalated to the viewer, and what they wait on.
create function public.my_work() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'assigned', coalesce((select jsonb_agg(private.work_item_json(i) order by i.due_on, i.created_at)
      from public.work_items i where i.assignee_id = auth.uid() and i.state in ('open', 'in_progress') and private.works_on(i.project_id)), '[]'::jsonb),
    'escalated', coalesce((select jsonb_agg(private.work_item_json(i) order by i.due_on, i.created_at)
      from private.escalated_to_me() i where i.assignee_id is distinct from auth.uid()), '[]'::jsonb),
    'waiting_on', coalesce((select jsonb_agg(private.work_item_json(i) order by i.due_on, i.created_at)
      from public.work_items i where i.created_by = auth.uid() and i.assignee_id <> auth.uid()
        and i.state in ('open', 'in_progress') and private.works_on(i.project_id)), '[]'::jsonb),
    'blockers', coalesce((select jsonb_agg(private.blocker_json(b) order by b.created_at desc)
      from public.blockers b where b.resolved_at is null and private.works_on(b.project_id)), '[]'::jsonb))
$$;

-- A project's Work tab: open and overdue items, open blockers, and resolved ones in the period.
create function public.project_work(p_project_id uuid, p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  zone text := (select timezone from public.projects where id = p_project_id);
begin
  if not private.works_on(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'open', coalesce((select jsonb_agg(private.work_item_json(i) order by i.due_on, i.created_at)
      from public.work_items i where i.project_id = p_project_id and i.state in ('open', 'in_progress') and private.can_see_work_item(i)), '[]'::jsonb),
    'blockers', coalesce((select jsonb_agg(private.blocker_json(b) order by b.created_at desc)
      from public.blockers b where b.project_id = p_project_id and b.resolved_at is null), '[]'::jsonb),
    'resolved', coalesce((select jsonb_agg(private.blocker_json(b) order by b.resolved_at desc)
      from public.blockers b where b.project_id = p_project_id and b.resolved_at is not null
        and (p_from is null or (b.resolved_at at time zone zone)::date >= p_from)
        and (p_to is null or (b.resolved_at at time zone zone)::date <= p_to)), '[]'::jsonb));
end
$$;

-- Every item the viewer may see in a project, for the history and its download. Person is the creator or the
-- assignee; the period is when anything happened to the item, in the project's timezone.
create function public.work_history(p_project_id uuid, p_person uuid default null, p_state text default null, p_from date default null, p_to date default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  zone text := (select timezone from public.projects where id = p_project_id);
begin
  if not private.works_on(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(private.work_item_json(i) || jsonb_build_object('events', (select count(*) from public.work_item_events e where e.item_id = i.id))
      order by i.updated_at desc, i.id)
    from public.work_items i
    where i.project_id = p_project_id and private.can_see_work_item(i)
      and (p_person is null or p_person in (i.created_by, i.assignee_id))
      and (p_state is null or p_state = i.state or p_state = 'overdue' and i.state in ('open', 'in_progress') and i.due_on < private.project_today(i.project_id))
      and (p_from is null and p_to is null or exists (
        select 1 from public.work_item_events e where e.item_id = i.id
          and (p_from is null or (e.created_at at time zone zone)::date >= p_from)
          and (p_to is null or (e.created_at at time zone zone)::date <= p_to)))
  ), '[]'::jsonb);
end
$$;

-- The people who appear in a project's items, for the history's person filter.
create function public.work_people(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.works_on(p_project_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', who, 'name', private.person_name(who)) order by lower(private.person_name(who)))
    from (select distinct unnest(array[i.created_by, i.assignee_id]) as who
      from public.work_items i where i.project_id = p_project_id and private.can_see_work_item(i)) people
  ), '[]'::jsonb);
end
$$;

-- What happened since the viewer last caught up, or in the days they chose, grouped by day in their own time zone.
create function public.catch_up(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  zone text := private.my_zone();
  marked timestamptz := (select caught_up_at from public.catch_up_marks where profile_id = auth.uid());
  starts timestamptz := coalesce(p_from::timestamp at time zone zone, case when p_to is null then marked end, now() - interval '7 days');
  ends timestamptz := coalesce((p_to + 1)::timestamp at time zone zone, now());
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'zone', zone,
    'from', starts,
    'to', ends,
    'caught_up_at', marked,
    'waiting_on_you', coalesce((select jsonb_agg(private.work_item_json(i) order by i.due_on, i.created_at)
      from public.work_items i where i.assignee_id = auth.uid() and i.state in ('open', 'in_progress') and private.works_on(i.project_id)), '[]'::jsonb),
    'you_wait_on', coalesce((select jsonb_agg(private.work_item_json(i) order by i.due_on, i.created_at)
      from public.work_items i where i.created_by = auth.uid() and i.assignee_id <> auth.uid()
        and i.state in ('open', 'in_progress') and private.works_on(i.project_id)), '[]'::jsonb),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'entries', entries) order by day desc)
      from (
        select (at at time zone zone)::date as day, jsonb_agg(entry order by at desc, entry ->> 'id') as entries
        from (
          -- New items, done or declined, and escalated.
          select e.created_at as at, jsonb_build_object(
              'id', e.id, 'at', e.created_at,
              'kind', case when e.kind = 'created' then 'item_created' when e.kind = 'escalated' then 'item_escalated' else 'item_' || e.state end,
              'item_id', i.id, 'title', i.title, 'project', p.name, 'note', e.note,
              'actor', private.person_name(e.actor_id), 'creator', private.person_name(i.created_by), 'assignee', private.person_name(i.assignee_id),
              'days_overdue', case when e.kind = 'escalated' then private.project_today(i.project_id) - i.due_on end) as entry
          from public.work_item_events e
          join public.work_items i on i.id = e.item_id
          join public.projects p on p.id = i.project_id
          where e.created_at >= starts and e.created_at < ends
            and (e.kind in ('created', 'escalated') or e.kind = 'state' and e.state in ('done', 'declined'))
            and private.can_see_work_item(i)
          union all
          -- Items that became overdue: at the end of their due day, if still not done then.
          select overdue_at, jsonb_build_object(
              'id', i.id || '-overdue', 'at', overdue_at, 'kind', 'item_overdue', 'item_id', i.id, 'title', i.title, 'project', p.name,
              'creator', private.person_name(i.created_by), 'assignee', private.person_name(i.assignee_id),
              'days_overdue', private.project_today(i.project_id) - i.due_on)
          from public.work_items i
          join public.projects p on p.id = i.project_id,
          lateral (select ((i.due_on + 1)::timestamp at time zone p.timezone) as overdue_at) o
          where overdue_at >= starts and overdue_at < ends and overdue_at <= now()
            and (i.closed_at is null or i.closed_at > overdue_at) and i.state <> 'cancelled'
            and private.can_see_work_item(i)
          union all
          -- Blockers raised, taken and resolved.
          select e.created_at, jsonb_build_object(
              'id', e.id, 'at', e.created_at, 'kind', 'blocker_' || e.kind, 'blocker_id', b.id, 'title', b.what, 'project', p.name,
              'note', e.note, 'actor', private.person_name(e.actor_id))
          from public.blocker_events e
          join public.blockers b on b.id = e.blocker_id
          join public.projects p on p.id = b.project_id
          where e.created_at >= starts and e.created_at < ends and e.kind in ('raised', 'taken', 'resolved')
            and private.works_on(b.project_id)
        ) happened
        group by 1
      ) grouped), '[]'::jsonb));
end
$$;

create function public.mark_caught_up() returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  marked timestamptz;
begin
  if not private.is_member() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.catch_up_marks as m (profile_id, caught_up_at) values (auth.uid(), now())
  on conflict (profile_id) do update set caught_up_at = excluded.caught_up_at
  returning m.caught_up_at into marked;
  return marked;
end
$$;

-- The daily job: records "escalated" once per overdue item, and returns one digest per manager and owner with the
-- items newly escalated to them. Service role only.
-- With p_email, it also claims one digest email per manager, within what is left of today's email limit, and records
-- each one so the limit counts it. Managers past the limit get no email; their items are still escalated.
create function public.escalate_work_items(p_email boolean default false) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  fresh uuid[];
  digests jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('work-escalations'));
  with inserted as (
    insert into public.work_item_events (item_id, actor_id, kind)
    select i.id, null, 'escalated' from public.work_items i
    where i.state in ('open', 'in_progress') and i.due_on < private.project_today(i.project_id)
    on conflict (item_id) where kind = 'escalated' do nothing
    returning item_id
  )
  select coalesce(array_agg(item_id), '{}') into fresh from inserted;
  select coalesce(jsonb_agg(jsonb_build_object('profile_id', r.id, 'email', r.email, 'name', private.person_name(r.id), 'items', items)
      order by r.id), '[]'::jsonb) into digests
    from public.profiles r,
    lateral (
      select jsonb_agg(jsonb_build_object('project', p.name, 'title', i.title, 'assignee', private.person_name(i.assignee_id),
        'creator', private.person_name(i.created_by), 'due_on', i.due_on, 'days_overdue', private.project_today(i.project_id) - i.due_on,
        'id', i.id) order by p.name, i.due_on) as items
      from public.work_items i join public.projects p on p.id = i.project_id
      where i.id = any (fresh) and private.is_escalation_target(r.id, i.project_id)
    ) mine
    where r.role in ('admin', 'super_admin') and items is not null;
  if not p_email then
    return digests;
  end if;
  select coalesce(jsonb_agg(d order by n), '[]'::jsonb) into digests
  from jsonb_array_elements(digests) with ordinality as e(d, n)
  where d->>'email' is not null and n <= private.emails_left_today();
  insert into public.audit_log (actor_id, action, entity, entity_id)
  select null, 'work.escalation.emailed', 'profile', (d->>'profile_id')::uuid from jsonb_array_elements(digests) d;
  return digests;
end
$$;

-- Every kind of email counts against the daily limit. This keeps the GitHub reminders, and adds any audited action
-- ending in ".emailed", so later features only need to name theirs that way.
create or replace function private.emails_used_today(p_now timestamp with time zone default now()) returns integer
language sql stable security definer set search_path = ''
as $$
  with today as (select date_trunc('day', p_now at time zone 'UTC') at time zone 'UTC' as starts)
  select (
    (select count(*) from public.email_log, today where started_at >= starts)
    + (select count(*) from public.profiles, today where request_notified_at >= starts)
    + (select count(*) from public.email_recipients r join public.emails e on e.id = r.email_id, today
       where coalesce(r.released_at, e.happened_at) >= starts and r.status not in ('failed', 'held', 'refused')
         and (e.direction = 'received' or r.token is not null))
    + (select count(distinct e.received_id) from public.emails e, today where e.happened_at >= starts)
    + (select count(*) from public.review_requests, today where requested_at >= starts and email_status <> 'failed')
    + (select count(*) from public.audit_log, today
       where (action = 'github.reminded' or action like '%.emailed') and created_at >= starts)
  )::integer
$$;

create index if not exists audit_log_emailed_idx on public.audit_log (created_at) where action like '%.emailed';

-- When someone's access ends, their open assigned items go back to whoever asked. Items they created stay, for a
-- manager to reassign.
create function private.return_work_items(p_profile_id uuid, p_last_day date) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  item public.work_items;
begin
  for item in
    select * from public.work_items
    where assignee_id = p_profile_id and created_by <> p_profile_id and state in ('open', 'in_progress')
    for update
  loop
    perform private.after_work_state(item, 'cancelled');
    update public.work_items set assignee_id = item.created_by, state = 'open', updated_at = now() where id = item.id;
    insert into public.work_item_events (item_id, actor_id, kind, state, assignee_id, note)
    values (item.id, auth.uid(), 'returned', 'open', item.created_by,
      'Returned to ' || private.person_name(item.created_by) || ' because ' || private.person_name(p_profile_id)
        || ' left. Their last working day was ' || to_char(p_last_day, 'FMDD Mon YYYY') || '.');
  end loop;
end
$$;

create or replace function private.finish_leaving(p_employee_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  person public.employees;
begin
  select * into person from public.employees where id = p_employee_id for update;
  if person.left_on is null or person.left_on >= private.project_today(person.project_id) then
    return;
  end if;
  if person.status = 'active' then
    update public.employees set status = 'archived' where id = person.id;
  end if;
  update public.review_requests q set cancelled_at = now()
  where q.reviewer_id in (select private.records_of(person.id)) and q.cancelled_at is null
    and exists (select 1 from public.pull_requests p where p.id = q.pull_request_id and p.state = 'open');
  if person.profile_id is not null then
    perform private.return_work_items(person.profile_id, person.left_on);
  end if;
end
$$;

create or replace function private.finish_manager_leaving(p_profile_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  last_day date := (select left_on from public.profiles where id = p_profile_id and role = 'admin' and left_on < private.org_today());
begin
  if last_day is null then
    return;
  end if;
  delete from public.project_access where profile_id = p_profile_id;
  perform private.return_work_items(p_profile_id, last_day);
end
$$;

-- For the leaver summary: their open items, both assigned to them and created by them, and the blockers they raised.
create function public.leaver_work(p_employee_id uuid) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  person uuid := (select profile_id from public.employees where id = p_employee_id);
begin
  if not (private.is_admin() and private.can_view_employee(p_employee_id)) then
    return null;
  end if;
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(private.work_item_json(i) || jsonb_build_object(
        'role', case when i.assignee_id = person then 'assigned to them' else 'created by them' end) order by i.due_on, i.created_at)
      from public.work_items i
      where person is not null and person in (i.assignee_id, i.created_by) and i.state in ('open', 'in_progress')), '[]'::jsonb),
    'blockers', coalesce((select jsonb_agg(private.blocker_json(b) order by b.created_at desc)
      from public.blockers b where person is not null and b.raised_by = person), '[]'::jsonb));
end
$$;

revoke execute on function private.works_on(uuid), private.is_escalation_target(uuid, uuid), private.add_working_days(date, integer),
  private.is_assignable(uuid, uuid), private.can_see_work_item(public.work_items), private.work_item_json(public.work_items),
  private.blocker_json(public.blockers), private.work_event(uuid, text, text, uuid, text), private.blocker_event(uuid, text, text, uuid),
  private.lock_work_item(uuid), private.after_work_state(public.work_items, text), private.lock_blocker(uuid),
  private.new_work_item(uuid, text, text, uuid, date, uuid),
  private.escalated_to_me(), private.return_work_items(uuid, date),
  public.my_work_projects(), public.assignable_people(uuid), public.set_work_due_days(uuid, integer),
  public.create_work_item(uuid, text, text, uuid, date), public.add_work_update(uuid, text), public.set_work_state(uuid, text, text),
  public.reassign_work_item(uuid, uuid, text), public.cancel_work_item(uuid, text),
  public.raise_blocker(uuid, text, text, uuid, uuid), public.take_blocker(uuid), public.resolve_blocker(uuid, text), public.reopen_blocker(uuid, text),
  public.work_item(uuid), public.blocker(uuid), public.my_work(), public.project_work(uuid, date, date),
  public.work_history(uuid, uuid, text, date, date), public.work_people(uuid), public.catch_up(date, date),
  public.mark_caught_up(), public.escalate_work_items(boolean), public.leaver_work(uuid)
  from public, anon, authenticated;
-- The row policies call these as the reader.
grant execute on function private.works_on(uuid), private.can_see_work_item(public.work_items) to authenticated;
grant execute on function public.my_work_projects(), public.assignable_people(uuid), public.set_work_due_days(uuid, integer),
  public.create_work_item(uuid, text, text, uuid, date), public.add_work_update(uuid, text), public.set_work_state(uuid, text, text),
  public.reassign_work_item(uuid, uuid, text), public.cancel_work_item(uuid, text),
  public.raise_blocker(uuid, text, text, uuid, uuid), public.take_blocker(uuid), public.resolve_blocker(uuid, text), public.reopen_blocker(uuid, text),
  public.work_item(uuid), public.blocker(uuid), public.my_work(), public.project_work(uuid, date, date),
  public.work_history(uuid, uuid, text, date, date), public.work_people(uuid), public.catch_up(date, date),
  public.mark_caught_up(), public.leaver_work(uuid)
  to authenticated;
grant execute on function public.escalate_work_items(boolean) to service_role;
