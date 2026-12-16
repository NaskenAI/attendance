-- Functions for taking attendance. They run with the caller's own rights, so
-- the Row Level Security policies on each table decide who can use them.

-- Whether an employee was active on a date: added on or before it, and not
-- archived before it, in the project's timezone.
create function private.was_active_on(
  p_created_at timestamptz, p_archived_at timestamptz, p_date date, p_timezone text
) returns boolean
language sql stable set search_path = ''
as $$
  select (p_created_at at time zone p_timezone)::date <= p_date
    and (p_archived_at is null or (p_archived_at at time zone p_timezone)::date >= p_date)
$$;

-- A meeting with everyone expected at it, or null when it does not exist or
-- the caller may not see it. Someone already ticked stays on the list even if
-- the meeting is later moved to a date when they were not active.
create function public.meeting_checklist(p_meeting_id uuid) returns jsonb
language sql stable security invoker set search_path = ''
as $$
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
        'id', e.id, 'full_name', e.full_name, 'employee_id', e.employee_id, 'attended', a.employee_id is not null))
      from public.employees e
      left join public.attendance a on a.meeting_id = m.id and a.employee_id = e.id
      where e.project_id = p.id
        and (a.employee_id is not null or private.was_active_on(e.created_at, e.archived_at, m.meeting_date, p.timezone))
    ), '[]'::jsonb))
  from public.meetings m
  join public.projects p on p.id = m.project_id
  where m.id = p_meeting_id
$$;

-- Ticks or unticks one employee. It touches only that employee's row, so
-- admins ticking different people never overwrite each other.
create function public.set_attended(
  p_meeting_id uuid, p_employee_id uuid, p_attended boolean
) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'only an admin can take attendance' using errcode = '42501';
  end if;
  if not p_attended then
    delete from public.attendance where meeting_id = p_meeting_id and employee_id = p_employee_id;
    return;
  end if;
  if not exists (
    select 1 from public.meetings m
    join public.projects p on p.id = m.project_id
    join public.employees e on e.project_id = p.id
    where m.id = p_meeting_id and e.id = p_employee_id
      and private.was_active_on(e.created_at, e.archived_at, m.meeting_date, p.timezone)
  ) then
    raise exception 'this employee was not expected at this meeting' using errcode = '22023';
  end if;
  -- Ticking someone twice keeps the first admin as the one who marked them.
  insert into public.attendance (meeting_id, employee_id) values (p_meeting_id, p_employee_id)
  on conflict (meeting_id, employee_id) do nothing;
end
$$;

-- Ticks everyone expected at a meeting. Returns how many were newly ticked.
create function public.mark_everyone_attended(p_meeting_id uuid) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  added integer;
begin
  if not private.is_admin() then
    raise exception 'only an admin can take attendance' using errcode = '42501';
  end if;
  insert into public.attendance (meeting_id, employee_id)
  select m.id, e.id
  from public.meetings m
  join public.projects p on p.id = m.project_id
  join public.employees e on e.project_id = p.id
  where m.id = p_meeting_id and m.status = 'held'
    and private.was_active_on(e.created_at, e.archived_at, m.meeting_date, p.timezone)
  on conflict (meeting_id, employee_id) do nothing;
  get diagnostics added = row_count;
  return added;
end
$$;

-- Saves the notes if nobody has changed them since p_version, and returns the
-- new version. Otherwise it changes nothing and fails with HTTP status 409.
create function public.save_meeting_notes(
  p_meeting_id uuid, p_notes text, p_version integer
) returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  saved integer;
begin
  if not private.is_admin() then
    raise exception 'only an admin can edit notes' using errcode = '42501';
  end if;
  update public.meetings set notes = nullif(p_notes, '')
  where id = p_meeting_id and notes_version = p_version
  returning notes_version into saved;
  if saved is null then
    raise exception 'the notes were changed by someone else' using errcode = 'PT409';
  end if;
  return saved;
end
$$;

revoke execute on function
  private.was_active_on(timestamptz, timestamptz, date, text),
  public.meeting_checklist(uuid),
  public.set_attended(uuid, uuid, boolean),
  public.mark_everyone_attended(uuid),
  public.save_meeting_notes(uuid, text, integer)
  from public, anon;
grant execute on function
  private.was_active_on(timestamptz, timestamptz, date, text),
  public.meeting_checklist(uuid),
  public.set_attended(uuid, uuid, boolean),
  public.mark_everyone_attended(uuid),
  public.save_meeting_notes(uuid, text, integer)
  to authenticated;
