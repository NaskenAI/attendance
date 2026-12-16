-- Audit log. Written only by triggers, so no code path can skip it.

create table public.audit_log (
  id bigint generated always as identity primary key,
  -- Null means a migration or other direct database change. Not a foreign key,
  -- so entries outlive the account that made them.
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id uuid not null,
  -- The class for students and sessions, the session for attendance marks.
  related_id uuid,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);

create index audit_log_created_idx on public.audit_log (created_at desc);
create index audit_log_entity_idx on public.audit_log (entity, entity_id);
create index audit_log_actor_idx on public.audit_log (actor_id, created_at desc);

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
create policy "super admin reads the audit log" on public.audit_log for select to authenticated
  using ((select private.is_super_admin()));

create function private.write_audit(
  p_action text, p_entity text, p_entity_id uuid, p_related_id uuid, p_before jsonb, p_after jsonb
) returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_log (actor_id, action, entity, entity_id, related_id, before, after)
  values (auth.uid(), p_action, p_entity, p_entity_id, p_related_id, p_before, p_after)
$$;

create function private.audit_profile_role() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.write_audit(
    case
      when new.role = 'rejected' then 'admin.rejected'
      when new.role = 'revoked' then 'admin.revoked'
      when new.role = 'admin' and old.role = 'revoked' then 'admin.restored'
      when new.role = 'admin' then 'admin.approved'
      else 'admin.role_changed'
    end,
    'profile', new.id, null,
    jsonb_build_object('role', old.role), jsonb_build_object('role', new.role));
  return null;
end
$$;
create trigger audit_profile_role after update of role on public.profiles
  for each row when (old.role is distinct from new.role)
  execute function private.audit_profile_role();

create function private.audit_student() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit('student.created', 'student', new.id, new.class_id, null, to_jsonb(new));
  elsif tg_op = 'UPDATE' then
    perform private.write_audit(
      case
        when old.status = 'active' and new.status = 'archived' then 'student.archived'
        when old.status = 'archived' and new.status = 'active' then 'student.restored'
        else 'student.edited'
      end,
      'student', new.id, new.class_id, to_jsonb(old), to_jsonb(new));
  else
    -- Permanent deletion also removes the student's details from older
    -- entries. The action, ids, actor and time stay.
    update public.audit_log set before = null, after = null
      where entity in ('student', 'attendance') and entity_id = old.id;
    perform private.write_audit('student.deleted', 'student', old.id, old.class_id, null, null);
  end if;
  return null;
end
$$;
create trigger audit_student after insert or update or delete on public.students
  for each row execute function private.audit_student();

-- Runs before the delete, while the session's marks can still be counted.
create function private.audit_session_delete() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.write_audit('session.deleted', 'session', old.id, old.class_id,
    to_jsonb(old) || (
      select jsonb_build_object(
        'present', count(*) filter (where a.status = 'present'),
        'absent', count(*) filter (where a.status = 'absent'))
      from public.attendance a where a.session_id = old.id),
    null);
  return old;
end
$$;
create trigger audit_session_delete before delete on public.sessions
  for each row execute function private.audit_session_delete();

create function private.audit_attendance() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit('attendance.marked', 'attendance', new.student_id, new.session_id,
      null, jsonb_build_object('status', new.status));
  elsif tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      perform private.write_audit('attendance.changed', 'attendance', new.student_id, new.session_id,
        jsonb_build_object('status', old.status), jsonb_build_object('status', new.status));
    end if;
  elsif exists (select 1 from public.students where id = old.student_id)
    and exists (select 1 from public.sessions where id = old.session_id) then
    -- Marks removed along with their student or session are covered by that
    -- deletion's own entry.
    perform private.write_audit('attendance.cleared', 'attendance', old.student_id, old.session_id,
      jsonb_build_object('status', old.status), null);
  end if;
  return null;
end
$$;
create trigger audit_attendance after insert or update or delete on public.attendance
  for each row execute function private.audit_attendance();
