-- Renames classes, students and sessions to projects, employees and meetings,
-- and changes attendance to a checklist: a row means the employee attended.
-- Existing rows are kept. Access rules stay exactly as strict as before.

-- Employee IDs become unique across all projects. Stop before changing
-- anything if that is not already true, instead of altering anyone's ID.
do $$
declare
  clashes integer;
begin
  select count(*) into clashes from (
    select 1 from public.students where roll_number is not null
    group by lower(btrim(roll_number)) having count(*) > 1
  ) as repeated;
  if clashes > 0 then
    raise exception '% roll numbers are used in more than one class. Make each one unique, then run this again.', clashes;
  end if;
end
$$;

-- Triggers that would otherwise log or change rows during the conversion, or
-- that name old columns.
drop trigger audit_attendance on public.attendance;
drop trigger prepare_attendance on public.attendance;

-- Tables and columns -------------------------------------------------------

alter table public.classes rename to projects;
alter table public.students rename to employees;
alter table public.sessions rename to meetings;

alter table public.projects rename column term_start_date to start_date;
alter table public.employees rename column class_id to project_id;
alter table public.employees rename column roll_number to employee_id;
alter table public.meetings rename column class_id to project_id;
alter table public.meetings rename column session_date to meeting_date;
alter table public.meetings rename column label to name;
alter table public.attendance rename column session_id to meeting_id;
alter table public.attendance rename column student_id to employee_id;
alter table public.attendance rename column class_id to project_id;

alter type public.student_status rename to employee_status;

-- Employee IDs: unique everywhere, ignoring case. Archived employees keep theirs.
drop index public.students_class_roll_key;
create unique index employees_employee_id_key on public.employees (lower(btrim(employee_id)));
create index employees_project_idx on public.employees (project_id);

-- Meetings: every one has a time and a name ----------------------------------

-- The default name, such as "16 Dec 2026, 5:09 pm". lib/dates.ts has the same rule.
create function private.meeting_name(p_date date, p_time time) returns text
language sql immutable set search_path = ''
as $$
  select to_char(p_date, 'FMDD Mon YYYY') || ', ' || to_char(p_date + p_time, 'FMHH12:MI am')
$$;

alter table public.meetings drop constraint sessions_class_id_session_date_start_time_label_key;
alter table public.meetings drop constraint sessions_label_check;

-- Meetings without a time get midnight. Ones that then share a date and time
-- are kept apart by a second each, which is never shown.
with timed as (
  select id, start_time is null as had_no_time,
    coalesce(start_time, time '00:00') as base_time,
    row_number() over (partition by project_id, meeting_date, coalesce(start_time, time '00:00')
      order by created_at, id) - 1 as position
  from public.meetings
)
update public.meetings m
set start_time = t.base_time + make_interval(secs => t.position),
    name = coalesce(nullif(btrim(m.name), ''), case
      when t.had_no_time then to_char(m.meeting_date, 'FMDD Mon YYYY')
      else private.meeting_name(m.meeting_date, t.base_time) end)
from timed t where t.id = m.id;

alter table public.meetings
  alter column start_time set not null,
  alter column name set not null,
  add constraint meetings_name_check check (char_length(btrim(name)) between 1 and 120),
  -- Starting a meeting that already exists opens it, so there is only ever one.
  add constraint meetings_project_date_time_key unique (project_id, meeting_date, start_time);

-- Discussion notes ---------------------------------------------------------

alter table public.meetings
  add column notes text check (char_length(notes) <= 10000),
  -- Goes up with every change, so a save can tell that someone else got there first.
  add column notes_version integer not null default 0;
grant update (notes) on public.meetings to authenticated;

create function private.count_notes_version() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.notes_version := old.notes_version + 1;
  return new;
end
$$;
create trigger count_notes_version before update on public.meetings
  for each row when (old.notes is distinct from new.notes)
  execute function private.count_notes_version();

-- Status ---------------------------------------------------------------------
-- A meeting is saved only when it is started or cancelled. Scheduled dates with
-- neither are worked out from the schedule, never stored.

create type public.meeting_status as enum ('held', 'cancelled');
alter table public.meetings
  add column status public.meeting_status not null default 'held',
  add column cancel_reason text check (char_length(btrim(cancel_reason)) between 1 and 200),
  -- The scheduled date this meeting stands for, kept even if it is moved.
  -- Empty for unscheduled meetings. Set by a trigger, never through the API.
  add column scheduled_for date,
  add column finished_at timestamptz,
  add constraint meetings_project_scheduled_for_key unique (project_id, scheduled_for),
  add constraint meetings_cancelled_check check (
    case status
      when 'cancelled' then cancel_reason is not null and scheduled_for is not null and finished_at is null
      else cancel_reason is null
    end);
grant insert (status, cancel_reason), update (status, cancel_reason, finished_at) on public.meetings to authenticated;

-- Attendance: a row means attended -------------------------------------------
-- "Missed" is worked out from who was expected, so absent rows are not needed.

drop policy "admins edit attendance" on public.attendance;
delete from public.attendance where status = 'absent';
alter table public.attendance drop column status, drop column updated_at;
drop type public.attendance_status;

-- Names of constraints, indexes, policies and triggers -----------------------

do $$
declare
  item record;
  new_name text;
begin
  for item in
    select conrelid::regclass as relation, conname as name from pg_constraint
    where connamespace = 'public'::regnamespace and conname ~ '(class|student|session|roll_number)'
  loop
    new_name := replace(replace(replace(replace(replace(replace(replace(item.name,
      'classes', 'projects'), 'students', 'employees'), 'sessions', 'meetings'),
      'roll_number', 'employee_id'), 'class', 'project'), 'student', 'employee'), 'session', 'meeting');
    execute format('alter table %s rename constraint %I to %I', item.relation, item.name, new_name);
  end loop;
  for item in
    select c.relname as name from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'i' and c.relname ~ '(class|student|session)'
  loop
    new_name := replace(replace(replace(replace(replace(replace(item.name,
      'classes', 'projects'), 'students', 'employees'), 'sessions', 'meetings'),
      'class', 'project'), 'student', 'employee'), 'session', 'meeting');
    execute format('alter index public.%I rename to %I', item.name, new_name);
  end loop;
end
$$;

alter policy "admins read classes" on public.projects rename to "admins read projects";
alter policy "admins add classes" on public.projects rename to "admins add projects";
alter policy "admins edit classes" on public.projects rename to "admins edit projects";
alter policy "admins read students" on public.employees rename to "admins read employees";
alter policy "admins add students" on public.employees rename to "admins add employees";
alter policy "admins edit students" on public.employees rename to "admins edit employees";
alter policy "super admin deletes students" on public.employees rename to "super admin deletes employees";
alter policy "admins read sessions" on public.meetings rename to "admins read meetings";
alter policy "admins add sessions" on public.meetings rename to "admins add meetings";
alter policy "admins edit sessions" on public.meetings rename to "admins edit meetings";
alter policy "admins delete sessions" on public.meetings rename to "admins delete meetings";

alter trigger check_class_timezone on public.projects rename to check_project_timezone;
alter function private.check_class_timezone() rename to check_project_timezone;
alter trigger prepare_student on public.employees rename to prepare_employee;
alter function private.prepare_student() rename to prepare_employee;
alter trigger audit_student on public.employees rename to audit_employee;
alter function private.audit_student() rename to audit_employee;
alter trigger audit_session_delete on public.meetings rename to audit_meeting_delete;
alter function private.audit_session_delete() rename to audit_meeting_delete;

-- Functions whose code names the old tables and columns ----------------------

create or replace function private.prepare_attendance() returns trigger
language plpgsql set search_path = ''
as $$
begin
  select m.project_id into new.project_id from public.meetings m
    where m.id = new.meeting_id and m.status = 'held';
  if new.project_id is null then
    raise exception 'there is no such meeting, or it was cancelled' using errcode = '23503';
  end if;
  new.marked_at := now();
  new.marked_by := auth.uid();
  return new;
end
$$;
create trigger prepare_attendance before insert on public.attendance
  for each row execute function private.prepare_attendance();

create or replace function private.audit_employee() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit('employee.created', 'employee', new.id, new.project_id, null, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    perform private.write_audit(
      case
        when old.status = 'active' and new.status = 'archived' then 'employee.archived'
        when old.status = 'archived' and new.status = 'active' then 'employee.restored'
        else 'employee.edited'
      end,
      'employee', new.id, new.project_id, to_jsonb(old), to_jsonb(new));
  else
    -- Permanent deletion also removes the employee's details from older
    -- entries. The action, ids, actor and time stay.
    update public.audit_log set before = null, after = null
      where entity in ('employee', 'attendance') and entity_id = old.id;
    perform private.write_audit('employee.deleted', 'employee', old.id, old.project_id, null, null);
  end if;
  return null;
end
$$;

-- What the log keeps about a meeting. Free text about what happened is left
-- out: it can name people, and their details must not outlive a permanent
-- deletion.
create function private.meeting_details(public.meetings) returns jsonb
language sql stable set search_path = ''
as $$ select to_jsonb($1) - 'notes' - 'notes_version' - 'cancel_reason' $$;

-- Runs before the delete, while the meeting's attendance can still be counted.
create or replace function private.audit_meeting_delete() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.write_audit('meeting.deleted', 'meeting', old.id, old.project_id,
    private.meeting_details(old) || jsonb_build_object('attended',
      (select count(*) from public.attendance a where a.meeting_id = old.id)),
    null);
  return old;
end
$$;

-- Moving a meeting can change who was expected, so edits are logged too.
create function private.audit_meeting_edit() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit('meeting.cancelled', 'meeting', new.id, new.project_id, null, private.meeting_details(new));
    return null;
  end if;
  if (old.name, old.meeting_date, old.start_time, old.status)
    is distinct from (new.name, new.meeting_date, new.start_time, new.status) then
    perform private.write_audit('meeting.edited', 'meeting', new.id, new.project_id,
      private.meeting_details(old), private.meeting_details(new));
  end if;
  -- Notes save themselves while someone types. One entry for each admin every
  -- ten minutes says who and when without flooding the log.
  if old.notes is distinct from new.notes and not exists (
    select 1 from public.audit_log l
    where l.entity = 'meeting' and l.entity_id = new.id and l.action = 'meeting.notes_edited'
      and l.actor_id is not distinct from auth.uid() and l.created_at > now() - interval '10 minutes'
  ) then
    perform private.write_audit('meeting.notes_edited', 'meeting', new.id, new.project_id, null, null);
  end if;
  return null;
end
$$;
create trigger audit_meeting_edit after update on public.meetings
  for each row execute function private.audit_meeting_edit();
create trigger audit_meeting_cancel after insert on public.meetings
  for each row when (new.status = 'cancelled')
  execute function private.audit_meeting_edit();

create or replace function private.audit_attendance() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit('attendance.marked', 'attendance', new.employee_id, new.meeting_id, null, null);
  elsif exists (select 1 from public.employees where id = old.employee_id)
    and exists (select 1 from public.meetings where id = old.meeting_id) then
    -- Attendance removed along with its employee or meeting is covered by that
    -- deletion's own entry.
    perform private.write_audit('attendance.cleared', 'attendance', old.employee_id, old.meeting_id, null, null);
  end if;
  return null;
end
$$;
create trigger audit_attendance after insert or delete on public.attendance
  for each row execute function private.audit_attendance();

-- Existing audit entries -----------------------------------------------------
-- The same facts under the new names. Actors and times are untouched.

update public.audit_log
set entity = 'employee',
    action = replace(action, 'student.', 'employee.'),
    before = (before - 'class_id' - 'roll_number')
      || jsonb_build_object('project_id', before -> 'class_id', 'employee_id', before -> 'roll_number'),
    after = (after - 'class_id' - 'roll_number')
      || jsonb_build_object('project_id', after -> 'class_id', 'employee_id', after -> 'roll_number')
where entity = 'student';

update public.audit_log
set entity = 'meeting',
    action = replace(action, 'session.', 'meeting.'),
    before = (before - 'class_id' - 'session_date' - 'label' - 'present' - 'absent')
      || jsonb_build_object('project_id', before -> 'class_id', 'meeting_date', before -> 'session_date',
        'name', before -> 'label', 'attended', before -> 'present')
where entity = 'session';

-- A mark of "absent" now means not attended. The original status stays in "after".
update public.audit_log
set action = case when after ->> 'status' = 'present' then 'attendance.marked' else 'attendance.cleared' end
where entity = 'attendance' and after is not null;
