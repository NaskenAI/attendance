-- Classes, students, sessions and attendance marks.

create type public.student_status as enum ('active', 'archived');
create type public.attendance_status as enum ('present', 'absent');

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text check (char_length(description) between 1 and 500),
  timezone text not null,
  term_start_date date,
  low_attendance_threshold smallint not null default 75
    check (low_attendance_threshold between 0 and 100),
  archived boolean not null default false,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete restrict,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 120),
  roll_number text check (char_length(btrim(roll_number)) between 1 and 40),
  email text check (char_length(email) between 3 and 254),
  phone text check (char_length(phone) between 3 and 32),
  notes text check (char_length(notes) between 1 and 1000),
  status public.student_status not null default 'active',
  -- Set by a trigger. With created_at it bounds which sessions count as held.
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, class_id),
  check ((status = 'archived') = (archived_at is not null))
);

-- Archived students keep their roll number, so restoring one never clashes.
create unique index students_class_roll_key on public.students (class_id, lower(btrim(roll_number)));

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes (id) on delete restrict,
  session_date date not null,
  start_time time,
  label text check (char_length(btrim(label)) between 1 and 60),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, class_id),
  -- Without "nulls not distinct", two sessions with no time or label could
  -- share a date by accident.
  unique nulls not distinct (class_id, session_date, start_time, label)
);

create table public.attendance (
  session_id uuid not null,
  student_id uuid not null,
  -- Copied from the session by a trigger. The two foreign keys below then
  -- guarantee that the student belongs to the session's class.
  class_id uuid not null,
  status public.attendance_status not null,
  marked_by uuid references public.profiles (id) on delete set null,
  marked_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (session_id, student_id),
  foreign key (session_id, class_id) references public.sessions (id, class_id) on delete cascade,
  foreign key (student_id, class_id) references public.students (id, class_id) on delete cascade
);

create index classes_created_by_idx on public.classes (created_by);
create index sessions_created_by_idx on public.sessions (created_by);
create index attendance_session_class_idx on public.attendance (session_id, class_id);
create index attendance_student_class_idx on public.attendance (student_id, class_id);
create index attendance_marked_by_idx on public.attendance (marked_by);

-- Triggers that own the derived columns --------------------------------------

create function private.check_class_timezone() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'unknown timezone' using errcode = '22023';
  end if;
  return new;
end
$$;
create trigger check_class_timezone before insert or update of timezone on public.classes
  for each row execute function private.check_class_timezone();

create function private.prepare_student() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  if new.status = 'active' then
    new.archived_at := null;
  elsif tg_op = 'INSERT' or old.status = 'active' then
    new.archived_at := now();
  end if;
  return new;
end
$$;
create trigger prepare_student before insert or update on public.students
  for each row execute function private.prepare_student();

create function private.prepare_attendance() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    select s.class_id into new.class_id from public.sessions s where s.id = new.session_id;
    new.marked_at := now();
  end if;
  new.marked_by := auth.uid();
  new.updated_at := now();
  return new;
end
$$;
create trigger prepare_attendance before insert or update of status on public.attendance
  for each row execute function private.prepare_attendance();

-- Row Level Security -------------------------------------------------------

alter table public.classes enable row level security;
alter table public.students enable row level security;
alter table public.sessions enable row level security;
alter table public.attendance enable row level security;

revoke all on public.classes, public.students, public.sessions, public.attendance
  from anon, authenticated;

-- Column grants: created_by, created_at, archived_at, marked_by and similar
-- columns cannot be written through the API.
grant select on public.classes, public.students, public.sessions, public.attendance to authenticated;
grant insert (name, description, timezone, term_start_date, low_attendance_threshold),
      update (name, description, timezone, term_start_date, low_attendance_threshold, archived)
  on public.classes to authenticated;
grant insert (class_id, full_name, roll_number, email, phone, notes),
      update (full_name, roll_number, email, phone, notes, status),
      delete
  on public.students to authenticated;
grant insert (class_id, session_date, start_time, label),
      update (session_date, start_time, label),
      delete
  on public.sessions to authenticated;
grant insert (session_id, student_id, status), update (status), delete
  on public.attendance to authenticated;

create policy "admins read classes" on public.classes for select to authenticated
  using ((select private.is_admin()));
create policy "admins add classes" on public.classes for insert to authenticated
  with check ((select private.is_admin()));
create policy "admins edit classes" on public.classes for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "admins read students" on public.students for select to authenticated
  using ((select private.is_admin()));
create policy "admins add students" on public.students for insert to authenticated
  with check ((select private.is_admin()));
create policy "admins edit students" on public.students for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "super admin deletes students" on public.students for delete to authenticated
  using ((select private.is_super_admin()));

create policy "admins read sessions" on public.sessions for select to authenticated
  using ((select private.is_admin()));
create policy "admins add sessions" on public.sessions for insert to authenticated
  with check ((select private.is_admin()));
create policy "admins edit sessions" on public.sessions for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "admins delete sessions" on public.sessions for delete to authenticated
  using ((select private.is_admin()));

create policy "admins read attendance" on public.attendance for select to authenticated
  using ((select private.is_admin()));
create policy "admins add attendance" on public.attendance for insert to authenticated
  with check ((select private.is_admin()));
create policy "admins edit attendance" on public.attendance for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "admins clear attendance" on public.attendance for delete to authenticated
  using ((select private.is_admin()));
