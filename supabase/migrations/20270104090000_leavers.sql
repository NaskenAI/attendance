-- People who leave: their access ends after their last working day, everything they did stays,
-- Delete is only for mistakes, and personal details go when asked or after a set number of years.

-- Who left, and when ----------------------------------------------------------------

alter table public.employees
  add column left_on date,
  -- When personal details were removed. The record stays, so that totals still add up.
  add column erased_at timestamptz,
  add constraint employees_left_check check (left_on is null or left_on >= start_date),
  add constraint employees_erased_check check (erased_at is null or left_on is not null);
-- Someone who has said when they leave is still active until then, but their end is already known.
alter table public.employees drop constraint employees_check;
alter table public.employees add constraint employees_check
  check (case when status = 'archived' then archived_at is not null else archived_at is null or left_on is not null end);
create index employees_left_idx on public.employees (left_on) where left_on is not null;

-- Managers who leave. The owner never does.
alter table public.profiles add column left_on date;

-- Today where the organisation is, for managers, who belong to no one project.
create function private.org_today() returns date
language sql stable set search_path = ''
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- The last moment of someone's last working day, where their project is.
create function private.end_of_day(p_day date, p_project_id uuid) returns timestamptz
language sql stable security definer set search_path = ''
as $$ select ((p_day + 1)::timestamp at time zone p.timezone) - interval '1 second' from public.projects p where p.id = p_project_id $$;

-- A private note about why someone left. Only the owner and managers read it.
create table public.leaver_notes (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid unique references public.employees (id) on delete cascade,
  profile_id uuid unique references public.profiles (id) on delete cascade,
  note text not null check (char_length(btrim(note)) between 1 and 1000),
  created_at timestamptz not null default now(),
  constraint leaver_notes_one_check check (num_nonnulls(employee_id, profile_id) = 1)
);
alter table public.leaver_notes enable row level security;
revoke all on public.leaver_notes from anon, authenticated;
grant select (id, employee_id, profile_id, note, created_at) on public.leaver_notes to authenticated;
-- Tech leads are employees, so they don't read it.
create policy "managers read notes about people who left" on public.leaver_notes for select to authenticated
  using ((select private.is_super_admin())
    or employee_id is not null and (select private.is_admin()) and private.can_view_employee(employee_id));

-- How long records of people who left are kept. One row; no number means for ever.
create table public.retention_settings (
  id boolean primary key default true check (id),
  years integer check (years between 1 and 50),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.retention_settings default values;
alter table public.retention_settings enable row level security;
revoke all on public.retention_settings from anon, authenticated;
grant select (years, updated_at) on public.retention_settings to authenticated;
create policy "the owner reads how long records are kept" on public.retention_settings for select to authenticated
  using ((select private.is_super_admin()));

-- Review requests stop waiting when the reviewer leaves.
alter table public.review_requests add column cancelled_at timestamptz;
-- The review pages read it as the person asking, and its rows are already limited to theirs.
grant select (cancelled_at) on public.review_requests to authenticated;

-- Access ends after the last working day ---------------------------------------------

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('admin', 'super_admin') and (left_on is null or left_on >= private.org_today())
  )
$$;

create or replace function private.my_employee_id() returns uuid
language sql stable security definer set search_path = ''
as $$
  select e.id from public.employees e
  join public.profiles p on p.id = e.profile_id
  where p.id = (select auth.uid()) and p.role::text = 'employee' and e.status = 'active'
    and (e.left_on is null or e.left_on >= private.project_today(e.project_id))
$$;

create or replace function private.project_level(p_profile_id uuid, p_project_id uuid) returns public.access_level
language sql stable security definer set search_path = ''
as $$
  select case p.role
    when 'super_admin' then 'manage'::public.access_level
    when 'admin' then (select a.level from public.project_access a
      where a.profile_id = p.id and a.project_id = p_project_id and (p.left_on is null or p.left_on >= private.org_today()))
    when 'employee' then (select a.level from public.project_access a
      join public.employees e on e.profile_id = a.profile_id and e.project_id = a.project_id and e.status = 'active'
        and (e.left_on is null or e.left_on >= private.project_today(e.project_id))
      where a.profile_id = p.id and a.project_id = p_project_id)
  end
  from public.profiles p where p.id = p_profile_id
$$;

-- When the signed-in person's access ended, or null while they have it. The app reads it as a column of profiles.
create function public.access_ended_on(p public.profiles) returns date
language sql stable security definer set search_path = ''
as $$
  select case
    when p.id is distinct from auth.uid() then null
    when p.role = 'admin' and p.left_on < private.org_today() then p.left_on
    when p.role = 'employee' and private.my_employee_id() is null
      then (select max(e.left_on) from public.employees e where e.profile_id = p.id and e.left_on is not null)
  end
$$;

-- A leaver's end is known from the moment they are marked, so every count stops after their last day.
create or replace function private.prepare_employee() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  -- Closed for good. Only the database's own functions keep its name and ID in step.
  if tg_op = 'UPDATE' and current_user in ('anon', 'authenticated') and old.moved_to is not null then
    raise exception 'this person moved to another project' using errcode = '42501';
  end if;
  new.email := nullif(lower(btrim(new.email)), '');
  if new.start_date is null then
    select (new.created_at at time zone p.timezone)::date into new.start_date
    from public.projects p where p.id = new.project_id;
  end if;
  if new.left_on is not null then
    new.archived_at := private.end_of_day(new.left_on, new.project_id);
  elsif new.status = 'active' then
    new.archived_at := null;
  elsif tg_op = 'INSERT' or old.status = 'active' then
    new.archived_at := now();
    if new.moved_on is not null then
      -- The day before is their last here.
      select (new.moved_on::timestamp at time zone p.timezone) - interval '1 second' into new.archived_at
      from public.projects p where p.id = new.project_id;
    end if;
  end if;
  return new;
end
$$;

-- Someone who left stays linked to their record, so that Restore brings back the same person.
create or replace function private.sync_employee_link(p_profile_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  account public.profiles;
  linked public.employees;
  target public.employees;
begin
  -- Someone can sign in at the moment an admin adds them. Taking turns on the
  -- email makes the later of the two see the other.
  perform pg_advisory_xact_lock(hashtextextended(email, 0)) from public.profiles where id = p_profile_id and email is not null;
  select * into account from public.profiles where id = p_profile_id for update;
  if not found then return; end if;

  if account.role in ('pending', 'rejected', 'employee') and private.has_verified_google(account.id, account.email) then
    select * into target from public.employees where email = account.email and status = 'active';
  end if;
  select * into linked from public.employees where profile_id = account.id;
  -- A leaver keeps their record until they join again.
  if target.id is null and linked.left_on is not null then
    return;
  end if;

  if linked.id is distinct from target.id then
    if linked.id is not null then
      update public.employees set profile_id = null where id = linked.id;
      perform private.write_audit('employee.unlinked', 'employee', linked.id, linked.project_id, null, null);
    end if;
    if target.id is not null then
      update public.employees set profile_id = account.id where id = target.id;
      perform private.write_audit('employee.linked', 'employee', target.id, target.project_id, null, null);
    end if;
  end if;

  if target.id is not null then
    update public.profiles set role = 'employee' where id = account.id and role <> 'employee';
  elsif account.role = 'employee' then
    update public.profiles set role = 'pending' where id = account.id;
  end if;
end
$$;

-- A cancelled request no longer waits.
create or replace function private.waiting_requests(p_project_id uuid)
returns table (pull_request_id uuid, requester_id uuid, reviewer_id uuid, since timestamptz)
language sql stable set search_path = ''
as $$
  select q.pull_request_id, q.requester_id, q.reviewer_id, min(q.requested_at)
  from public.review_requests q
  join public.pull_requests p on p.id = q.pull_request_id and p.state = 'open'
  where q.project_id = p_project_id and q.email_status <> 'failed' and q.cancelled_at is null and not exists (
    select 1 from public.pr_reviews v
    where v.pull_request_id = p.id and v.reviewer_id = private.github_id_of(q.reviewer_id) and v.submitted_at >= q.requested_at)
  group by 1, 2, 3
$$;

-- Marking someone as left, and bringing them back ------------------------------------

-- What is done once the last working day is over: the record is closed, any tech lead level
-- goes (a trigger does that), and review requests waiting for them are cancelled.
create function private.finish_leaving(p_employee_id uuid) returns void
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
end
$$;

create function private.finish_manager_leaving(p_profile_id uuid) returns void
language sql security definer set search_path = ''
as $$
  delete from public.project_access a using public.profiles p
  where p.id = p_profile_id and a.profile_id = p.id and p.role = 'admin' and p.left_on < private.org_today()
$$;

create function private.save_leaver_note(p_employee_id uuid, p_profile_id uuid, p_note text) returns void
language sql security definer set search_path = ''
as $$
  delete from public.leaver_notes where employee_id = p_employee_id or profile_id = p_profile_id;
  insert into public.leaver_notes (employee_id, profile_id, note)
  select p_employee_id, p_profile_id, btrim(p_note) where nullif(btrim(p_note), '') is not null;
$$;

-- The owner, and managers with Edit on the person's project. Never for oneself.
create function public.mark_as_left(p_employee_id uuid, p_last_day date, p_note text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  person public.employees;
begin
  select * into person from public.employees where id = p_employee_id for update;
  if not found or not private.is_admin() or not private.can_manage_project(person.project_id) then
    raise exception 'only the owner and managers with Edit can mark someone as left' using errcode = '42501';
  end if;
  if person.profile_id is not distinct from auth.uid() then
    raise exception 'nobody can mark themselves as left' using errcode = '42501';
  end if;
  if person.status <> 'active' or person.moved_to is not null or person.left_on is not null then
    raise exception 'only someone active can leave' using errcode = 'PT409';
  end if;
  if p_last_day is null or p_last_day < person.start_date or p_last_day > private.project_today(person.project_id) + 366 then
    raise exception 'the last working day is on or after the start date, and within a year' using errcode = 'PT422';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) > 1000 then
    raise exception 'the note is too long' using errcode = 'PT422';
  end if;
  update public.employees set left_on = p_last_day where id = person.id;
  perform private.save_leaver_note(person.id, null, p_note);
  perform private.write_audit('employee.left', 'employee', person.id, person.project_id, null, jsonb_build_object('last_day', p_last_day));
  perform private.finish_leaving(person.id);
end
$$;

-- Brings someone back with all their history. Access they had as a tech lead is not given back.
create function public.restore_leaver(p_employee_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  person public.employees;
begin
  select * into person from public.employees where id = p_employee_id for update;
  if not found or not private.is_admin() or not private.can_manage_project(person.project_id) then
    raise exception 'only the owner and managers with Edit can bring someone back' using errcode = '42501';
  end if;
  if person.left_on is null or person.moved_to is not null then
    raise exception 'this person has not left' using errcode = 'PT409';
  end if;
  if person.erased_at is not null then
    raise exception 'their details were removed' using errcode = 'PT409';
  end if;
  if exists (select 1 from public.employees where email = person.email and status = 'active' and id <> person.id) then
    raise exception 'someone active has this email' using errcode = '23505';
  end if;
  update public.employees set left_on = null, status = 'active' where id = person.id;
  delete from public.leaver_notes where employee_id = person.id;
  perform private.write_audit('employee.rejoined', 'employee', person.id, person.project_id, jsonb_build_object('last_day', person.left_on), null);
  if person.profile_id is not null then
    perform private.sync_employee_link(person.profile_id);
  end if;
end
$$;

create function public.mark_manager_as_left(p_profile_id uuid, p_last_day date, p_note text default null) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  account public.profiles;
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can mark a manager as left' using errcode = '42501';
  end if;
  select * into account from public.profiles where id = p_profile_id for update;
  if not found or account.role <> 'admin' or account.left_on is not null then
    raise exception 'only a current manager can leave' using errcode = 'PT409';
  end if;
  if p_last_day is null or p_last_day < (account.created_at at time zone 'Asia/Kolkata')::date or p_last_day > private.org_today() + 366 then
    raise exception 'the last working day is after they joined, and within a year' using errcode = 'PT422';
  end if;
  if char_length(btrim(coalesce(p_note, ''))) > 1000 then
    raise exception 'the note is too long' using errcode = 'PT422';
  end if;
  update public.profiles set left_on = p_last_day where id = account.id;
  perform private.save_leaver_note(null, account.id, p_note);
  perform private.write_audit('manager.left', 'profile', account.id, null, null, jsonb_build_object('last_day', p_last_day));
  perform private.finish_manager_leaving(account.id);
end
$$;

-- A manager who comes back starts with no projects, as after Make manager.
create function public.restore_manager(p_profile_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  account public.profiles;
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can bring a manager back' using errcode = '42501';
  end if;
  select * into account from public.profiles where id = p_profile_id and role = 'admin' and left_on is not null for update;
  if not found then
    raise exception 'this manager has not left' using errcode = 'PT409';
  end if;
  delete from public.project_access where profile_id = account.id;
  update public.profiles set left_on = null where id = account.id;
  delete from public.leaver_notes where profile_id = account.id;
  perform private.write_audit('manager.rejoined', 'profile', account.id, null, jsonb_build_object('last_day', account.left_on), null);
end
$$;

-- Former managers, for the owner.
create function public.former_managers() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(p.full_name, p.email), 'email', p.email,
      'last_day', p.left_on, 'ended', p.left_on < private.org_today(), 'note', n.note) order by p.left_on desc, p.email), '[]')
  from public.profiles p left join public.leaver_notes n on n.profile_id = p.id
  where private.is_super_admin() and p.role = 'admin' and p.left_on is not null
$$;

-- Delete is for mistakes ----------------------------------------------------------------

-- Whether anything was recorded about someone, in any of their records.
create function private.has_history(p_employee_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  with records as (select private.records_of(p_employee_id) as id)
  select exists (select 1 from public.attendance where employee_id in (select id from records))
    or exists (select 1 from public.weekly_reports where employee_id in (select id from records))
    or exists (select 1 from public.review_requests where requester_id in (select id from records) or reviewer_id in (select id from records))
    or exists (select 1 from public.emails where employee_id in (select id from records))
    or exists (select 1 from public.email_recipients where employee_id in (select id from records))
    or exists (select 1 from public.time_entries t join public.employees e on e.profile_id = t.profile_id where e.id in (select id from records))
$$;

-- For the owner's Delete button. Null for anyone else.
create function public.can_delete_employee(p_employee_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select not private.has_history(p_employee_id) where private.is_super_admin() $$;

drop policy "super admin deletes employees, with their earlier records" on public.employees;
create policy "the owner deletes employees with no history" on public.employees for delete to authenticated
  using ((select private.is_super_admin()) and moved_to is null and not private.has_history(id));

-- The leaver summary ----------------------------------------------------------------------

-- Everything recorded about a former employee, across every project they were on.
create function public.leaver_summary(p_employee_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  with person as (
    select e.* from public.employees e
    where e.id = p_employee_id and e.moved_to is null and private.is_admin() and private.can_view_employee(e.id)
  ),
  records as (
    select e.*, p.name as project, p.timezone from public.employees e join public.projects p on p.id = e.project_id
    where e.id in (select private.records_of(id) from person)
  ),
  account as (select profile_id as id from person where profile_id is not null),
  logins as (select g.github_user_id as id from public.github_accounts g where g.employee_id in (select id from records)),
  hours as (
    select coalesce(p.name, 'Personal') as project, to_char(t.started_at at time zone coalesce(p.timezone, 'Asia/Kolkata'), 'YYYY-MM') as month,
      round(sum(extract(epoch from t.ended_at - t.started_at)) / 3600, 2) as hours
    from public.time_entries t left join public.projects p on p.id = t.project_id
    where t.profile_id in (select id from account) and t.kind = 'work' and t.ended_at is not null
    group by 1, 2
  )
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
    'hours', coalesce((select jsonb_agg(to_jsonb(h) order by h.month, h.project) from hours h), '[]'),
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
$$;

-- Former employees, with their last working day, for People > Archived.
create function public.former_employees(p_project_id uuid default null) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'last_day', e.left_on, 'erased', e.erased_at is not null) order by e.left_on desc), '[]')
  from public.employees e
  where e.left_on is not null and e.moved_to is null and (p_project_id is null or e.project_id = p_project_id)
    and private.can_view_employee(e.id)
$$;

-- Removing personal details --------------------------------------------------------------

create sequence private.former_employee_number;

-- Leaves counts, hours and dates, and takes out names, addresses, phone numbers and notes.
create function private.erase_person(p_employee_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  person public.employees;
  label text;
  records uuid[];
begin
  select * into person from public.employees where id = p_employee_id and moved_to is null for update;
  if not found or person.erased_at is not null then
    return;
  end if;
  label := 'Former employee #' || nextval('private.former_employee_number');
  records := array(select private.records_of(person.id));
  -- Earlier records first: the newest one copies its name to them.
  update public.employees set full_name = label, employee_id = null, email = null, phone = null, notes = null,
    erased_at = now(), left_on = coalesce(left_on, person.left_on)
  where id = any (records) and id <> person.id;
  update public.employees set full_name = label, employee_id = null, email = null, phone = null, notes = null, erased_at = now()
  where id = person.id;
  delete from public.leaver_notes where employee_id = any (records) or profile_id = person.profile_id;
  delete from public.github_accounts where employee_id = any (records);
  delete from public.email_reply_addresses where employee_id = any (records) or profile_id = person.profile_id;
  update public.emails set from_address = label where employee_id = any (records) and direction = 'received';
  update public.email_recipients set address = label, message_id = null where employee_id = any (records);
  update public.email_log set recipient = label, error = null where employee_id = any (records) or profile_id = person.profile_id;
  -- What the log kept of them, as when a record is deleted.
  update public.audit_log set before = null, after = null where entity_id = any (records) or entity_id = person.profile_id;
  if person.profile_id is not null then
    update public.time_entries set note = null where profile_id = person.profile_id;
    update public.time_labels set name = label || ' ' || left(id::text, 8) where profile_id = person.profile_id;
    update public.to_dos set title = label, notes = null where profile_id = person.profile_id;
    update public.events set title = label, notes = null, location = null where profile_id = person.profile_id;
    delete from public.calendar_links where profile_id = person.profile_id;
    delete from public.employee_requests where profile_id = person.profile_id;
    -- An account must have an address. This one is on a domain that can never receive mail (RFC 2606).
    update public.profiles set full_name = label, organisation = null, request_reason = null,
      email = lower(regexp_replace(label, '[^A-Za-z0-9]+', '-', 'g')) || '@erased.invalid'
    where id = person.profile_id;
    -- They can never sign in as this account again.
    update auth.users set email = null, raw_user_meta_data = '{}'::jsonb where id = person.profile_id;
    delete from auth.identities where user_id = person.profile_id;
  end if;
  perform private.write_audit('employee.erased', 'employee', person.id, person.project_id, null, jsonb_build_object('name', label));
end
$$;

-- For someone who asks to be erased. The owner types the person's name to confirm.
create function public.erase_former_employee(p_employee_id uuid, p_confirm text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  person public.employees;
begin
  if not private.is_super_admin() then
    raise exception 'only the owner can remove personal details' using errcode = '42501';
  end if;
  select * into person from public.employees where id = p_employee_id and moved_to is null;
  if not found or person.left_on is null or person.status <> 'archived' then
    raise exception 'only a former employee can be erased' using errcode = 'PT409';
  end if;
  if person.erased_at is not null then
    raise exception 'already erased' using errcode = 'PT409';
  end if;
  if btrim(coalesce(p_confirm, '')) <> person.full_name then
    raise exception 'type their name to confirm' using errcode = 'PT422';
  end if;
  perform private.erase_person(person.id);
end
$$;

create function public.set_retention(p_years integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  earlier integer;
begin
  if not private.is_super_admin() then
    raise exception 'only the owner sets how long records are kept' using errcode = '42501';
  end if;
  if p_years is not null and p_years not between 1 and 50 then
    raise exception 'between 1 and 50 years' using errcode = 'PT422';
  end if;
  select years into earlier from public.retention_settings for update;
  update public.retention_settings set years = p_years, updated_by = auth.uid(), updated_at = now() where id;
  perform private.write_audit('retention.changed', 'settings', auth.uid(), null, jsonb_build_object('years', earlier), jsonb_build_object('years', p_years));
end
$$;

-- The daily job ---------------------------------------------------------------------------

-- For the server only. Finishes leaving for everyone whose last day is over, and removes the
-- personal details of anyone kept longer than the owner's setting.
create function public.finish_leavers() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  finished integer := 0;
  erased integer := 0;
  keep integer := (select years from public.retention_settings);
  person record;
begin
  for person in
    select e.id from public.employees e where e.left_on is not null and e.moved_to is null
      and (e.status = 'active' or exists (select 1 from public.review_requests q where q.reviewer_id = e.id and q.cancelled_at is null))
      and e.left_on < private.project_today(e.project_id)
  loop
    perform private.finish_leaving(person.id);
    finished := finished + 1;
  end loop;
  perform private.finish_manager_leaving(p.id) from public.profiles p where p.role = 'admin' and p.left_on < private.org_today();
  if keep is not null then
    for person in
      select e.id from public.employees e
      where e.left_on is not null and e.moved_to is null and e.erased_at is null and e.status = 'archived'
        and (e.left_on + make_interval(years => keep))::date < private.project_today(e.project_id)
    loop
      perform private.erase_person(person.id);
      erased := erased + 1;
    end loop;
  end if;
  return jsonb_build_object('finished', finished, 'erased', erased);
end
$$;

-- Who may call what ------------------------------------------------------------------------

revoke execute on function private.org_today(), private.end_of_day(date, uuid), private.finish_leaving(uuid),
  private.finish_manager_leaving(uuid), private.save_leaver_note(uuid, uuid, text), private.has_history(uuid), private.erase_person(uuid),
  public.access_ended_on(public.profiles), public.mark_as_left(uuid, date, text), public.restore_leaver(uuid),
  public.mark_manager_as_left(uuid, date, text), public.restore_manager(uuid), public.former_managers(), public.can_delete_employee(uuid),
  public.leaver_summary(uuid), public.former_employees(uuid), public.erase_former_employee(uuid, text), public.set_retention(integer),
  public.finish_leavers()
from public, anon, authenticated;
grant execute on function private.org_today(), private.end_of_day(date, uuid), private.has_history(uuid) to authenticated;
grant execute on function public.access_ended_on(public.profiles), public.mark_as_left(uuid, date, text), public.restore_leaver(uuid),
  public.mark_manager_as_left(uuid, date, text), public.restore_manager(uuid), public.former_managers(), public.can_delete_employee(uuid),
  public.leaver_summary(uuid), public.former_employees(uuid), public.erase_former_employee(uuid, text), public.set_retention(integer)
to authenticated;
grant execute on function public.finish_leavers() to service_role;
