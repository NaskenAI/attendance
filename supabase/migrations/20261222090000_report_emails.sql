-- Weekly report emails, and sharing reports with the team.

-- Project settings -----------------------------------------------------------

alter table public.projects
  add column share_reports boolean not null default false,
  add column remind_day_before boolean not null default false,
  -- The newest week a digest was prepared for, so that each week gets one.
  add column last_digest_week date;
grant insert (share_reports, remind_day_before), update (share_reports, remind_day_before)
  on public.projects to authenticated;

-- The same as before, with the two settings added.
drop function public.save_project(text, text, integer, smallint[], time, text, date, uuid, boolean, smallint);
create function public.save_project(
  p_name text, p_timezone text, p_threshold integer, p_weekdays smallint[],
  p_start_time time default null, p_description text default null, p_start_date date default null,
  p_id uuid default null, p_weekly_reports boolean default true, p_report_due_weekday smallint default 1,
  p_share_reports boolean default false, p_remind_day_before boolean default false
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
    insert into public.projects (name, description, timezone, start_date, low_attendance_threshold,
      weekly_reports, report_due_weekday, share_reports, remind_day_before)
    values (p_name, p_description, p_timezone, p_start_date, p_threshold, p_weekly_reports, p_report_due_weekday,
      p_share_reports, p_remind_day_before)
    returning id into saved;
  else
    update public.projects set name = p_name, description = p_description, timezone = p_timezone,
      start_date = p_start_date, low_attendance_threshold = p_threshold,
      weekly_reports = p_weekly_reports, report_due_weekday = p_report_due_weekday,
      share_reports = p_share_reports, remind_day_before = p_remind_day_before
    where id = p_id returning id into saved;
  end if;
  if saved is not null then
    perform private.set_schedule(saved, p_weekdays, p_start_time);
  end if;
  return saved;
end
$$;

-- The same as before, for any moment, so that due times can be tested.
drop function private.report_weeks(uuid, uuid);
-- Every week up to this one for a project's employees, or for one of them, and
-- what became of it. A week is required when the person was active, and reports
-- were on, for all of it. The week someone joins or leaves is optional.
create function private.report_weeks(
  p_project_id uuid, p_employee_id uuid default null, p_now timestamptz default now())
returns table (employee_id uuid, week_start date, due_on date, status text, report_id uuid, late boolean)
language sql stable set search_path = ''
as $$
  with people as (
    select e.id, clock.today, p.report_due_weekday,
      (e.archived_at at time zone p.timezone)::date as left_on,
      case when p.weekly_reports and not p.archived then greatest(e.start_date, p.reports_from) end as begins
    from public.projects p
    join public.employees e on e.project_id = p.id
    cross join lateral (select (p_now at time zone p.timezone)::date as today) as clock
    where p.id = p_project_id and (p_employee_id is null or e.id = p_employee_id)
  ),
  weeks as (
    select person.id, day::date as week_start
    from people person
    cross join lateral generate_series(private.week_of(person.begins)::timestamp,
      private.week_of(least(person.today, person.left_on))::timestamp, interval '1 week') as day
    union
    select r.employee_id, r.week_start from public.weekly_reports r join people person on person.id = r.employee_id
  )
  select w.id, w.week_start, due.due_on,
    case
      when r.status = 'submitted' then case when r.late then 'late' else 'submitted' end
      when r.status is not null then r.status::text
      when w.week_start < person.begins or w.week_start + 6 > person.left_on then 'optional'
      when person.today > due.due_on then 'missing'
      else 'due'
    end, r.id, r.late
  from weeks w
  join people person on person.id = w.id
  left join public.weekly_reports r on r.employee_id = w.id and r.week_start = w.week_start
  cross join lateral (select coalesce(r.due_on, w.week_start + 6 + person.report_due_weekday) as due_on) as due
$$;

-- Sharing --------------------------------------------------------------------

create function private.is_shared_with_me(p_employee_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.employees e join public.projects p on p.id = e.project_id
    where e.id = p_employee_id and e.status = 'active' and p.share_reports and p.id = private.my_project_id())
$$;
-- Submitted reports only. Drafts and reopened reports stay private, and GitHub
-- activity has its own rules, which this does not change.
create policy "employees read shared reports" on public.weekly_reports for select to authenticated
  using (status = 'submitted' and private.is_shared_with_me(employee_id));

-- Colleagues' submitted reports, newest week first. Empty when sharing is off.
create function public.team_reports()
returns table (report_id uuid, full_name text, week_start date, late boolean, submitted_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select r.id, e.full_name, r.week_start, r.late, r.submitted_at
  from public.weekly_reports r join public.employees e on e.id = r.employee_id
  where r.status = 'submitted' and e.id <> private.my_employee_id() and private.is_shared_with_me(e.id)
  order by r.week_start desc, lower(e.full_name), r.id limit 500
$$;
-- The author of a report the caller may read.
create function public.team_report_author(p_report_id uuid) returns text
language sql stable security definer set search_path = ''
as $$
  select e.full_name from public.weekly_reports r join public.employees e on e.id = r.employee_id
  where r.id = p_report_id and r.status = 'submitted' and private.is_shared_with_me(e.id)
$$;

-- The same as before, with whether reports are shared.
create or replace function public.my_account() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', e.id, 'full_name', e.full_name, 'employee_id', e.employee_id, 'email', e.email,
    'start_date', e.start_date, 'project_id', p.id, 'project_name', p.name, 'share_reports', p.share_reports)
  from public.employees e join public.projects p on p.id = e.project_id
  where e.id = private.my_employee_id()
$$;

-- Each person's choices ---------------------------------------------------------

-- No row means the defaults.
create table public.email_settings (
  profile_id uuid primary key default auth.uid() references public.profiles (id) on delete cascade,
  digests boolean not null default true,
  submissions boolean not null default false
);
alter table public.email_settings enable row level security;
revoke all on public.email_settings from anon, authenticated;
grant select, insert, update on public.email_settings to authenticated;
create policy "people manage their own email settings" on public.email_settings for all to authenticated
  using (profile_id = (select auth.uid()) and ((select private.is_admin()) or (select private.my_employee_id()) is not null))
  with check (profile_id = (select auth.uid()) and ((select private.is_admin()) or (select private.my_employee_id()) is not null));

-- The log -------------------------------------------------------------------------

create type public.email_kind as enum ('digest', 'reminder', 'submission');
-- 'sending' is written before the email leaves. If it stays, nobody knows whether
-- the email went out, so it is never sent again. 'failed' means it was refused.
create type public.email_status as enum ('queued', 'sending', 'sent', 'failed', 'skipped');
create table public.email_log (
  id uuid primary key default gen_random_uuid(),
  -- One email for one occasion and person, whatever happens.
  key text not null unique,
  kind public.email_kind not null,
  project_id uuid not null references public.projects (id) on delete cascade,
  week_start date not null,
  report_id uuid references public.weekly_reports (id) on delete cascade,
  recipient text not null,
  -- An admin has a profile here, an employee an employee record. Deleting it deletes their rows.
  profile_id uuid references public.profiles (id) on delete cascade,
  employee_id uuid references public.employees (id) on delete cascade,
  status public.email_status not null default 'queued',
  attempts smallint not null default 0,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  sent_at timestamptz,
  resend_id text,
  error text check (char_length(error) <= 200),
  check ((profile_id is null) <> (employee_id is null))
);
create index email_log_waiting_idx on public.email_log (created_at) where status in ('queued', 'failed');
create index email_log_started_idx on public.email_log (started_at);
alter table public.email_log enable row level security;
revoke all on public.email_log from anon, authenticated;
grant select on public.email_log to authenticated;
grant select, update on public.email_log to service_role;
create policy "admins read the email log" on public.email_log for select to authenticated
  using ((select private.is_admin()));

-- Whether an email still makes sense. Asked again just before it is sent.
create function private.is_email_wanted(l public.email_log, p_now timestamptz) returns boolean
language sql stable set search_path = ''
as $$
  select case
    when l.profile_id is not null then exists (
      select 1 from public.profiles p left join public.email_settings s on s.profile_id = p.id
      where p.id = l.profile_id and p.email = l.recipient and p.role in ('admin', 'super_admin')
        and case l.kind
          when 'digest' then coalesce(s.digests, true)
          when 'submission' then coalesce(s.submissions, false)
            and exists (select 1 from public.weekly_reports r where r.id = l.report_id and r.status = 'submitted')
          else false end)
    else exists (
      select 1 from public.employees e
      join public.projects p on p.id = e.project_id
      left join public.email_settings s on s.profile_id = e.profile_id
      where e.id = l.employee_id and e.email = l.recipient and e.status = 'active' and e.project_id = l.project_id
        -- For someone who is also an admin, admin access wins: they get the admins' email only.
        and not exists (select 1 from public.profiles a where a.role in ('admin', 'super_admin') and lower(a.email) = lower(e.email))
        and case l.kind
          when 'digest' then p.share_reports and coalesce(s.digests, true)
          when 'reminder' then p.remind_day_before and exists (
            select 1 from private.report_weeks(p.id, e.id, p_now) w
            where w.week_start = l.week_start and w.status in ('due', 'draft', 'reopened')
              and w.due_on >= (p_now at time zone p.timezone)::date)
          else false end)
  end
$$;

-- For the server's secret key only, like everything below. Works out from each
-- project's own clock what is due, and adds it to the log once.
create function public.queue_report_emails(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  project record;
  week date;
  added integer := 0;
  step integer;
begin
  delete from public.email_log where created_at < p_now - interval '1 year';
  for project in
    select p.*, (p_now at time zone p.timezone)::date as today from public.projects p
    where p.weekly_reports and not p.archived order by p.id for update
  loop
    -- The newest week whose due day is over: due_on < today.
    week := private.week_of(project.today - 7 - project.report_due_weekday);
    if week > coalesce(project.last_digest_week, '-infinity') then
      update public.projects set last_digest_week = week where id = project.id;
      if exists (select 1 from private.report_weeks(project.id, null, p_now) w
                 where w.week_start = week and w.status <> 'optional') then
        insert into public.email_log (key, kind, project_id, week_start, recipient, profile_id, employee_id)
        select concat_ws(':', 'digest', project.id, week, who.id), 'digest', project.id, week,
          who.email, who.profile_id, who.employee_id
        from (
          select p.id, p.email, p.id as profile_id, null::uuid as employee_id
          from public.profiles p where p.role in ('admin', 'super_admin')
          union all
          select e.id, e.email, null, e.id from public.employees e
          where e.project_id = project.id and e.status = 'active' and e.email is not null and project.share_reports
        ) as who
        on conflict (key) do nothing;
        get diagnostics step = row_count;
        added := added + step;
      end if;
    end if;

    -- Due tomorrow. A run that comes a day late still reminds on the due day.
    if project.remind_day_before then
      insert into public.email_log (key, kind, project_id, week_start, recipient, employee_id)
      select concat_ws(':', 'reminder', project.id, w.week_start, e.id), 'reminder', project.id, w.week_start, e.email, e.id
      from private.report_weeks(project.id, null, p_now) w join public.employees e on e.id = w.employee_id
      where w.due_on in (project.today, project.today + 1) and w.status in ('due', 'draft', 'reopened')
        and e.status = 'active' and e.email is not null
      on conflict (key) do nothing;
      get diagnostics step = row_count;
      added := added + step;
    end if;
  end loop;
  return added;
end
$$;

-- One email for each admin who asked, each time a report is submitted.
create function public.queue_submission_emails(p_report_id uuid) returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  added integer;
begin
  insert into public.email_log (key, kind, project_id, week_start, report_id, recipient, profile_id)
  select concat_ws(':', 'submission', r.id, extract(epoch from r.submitted_at), p.id), 'submission', e.project_id,
    r.week_start, r.id, p.email, p.id
  from public.weekly_reports r
  join public.employees e on e.id = r.employee_id
  join public.email_settings s on s.submissions
  join public.profiles p on p.id = s.profile_id and p.role in ('admin', 'super_admin')
  where r.id = p_report_id and r.status = 'submitted'
  on conflict (key) do nothing;
  get diagnostics added = row_count;
  return added;
end
$$;

-- Takes the next email to send, or returns null. One at a time, so that a run
-- that is cut off loses at most one. At most 90 leave in a UTC day, which is how
-- Resend counts: its free plan allows 100, and access request emails use some too.
-- A failed email waits for a later run, at least an hour on by this clock, and is
-- tried five times in all, for a week.
create function public.claim_email(p_report_id uuid default null, p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  item public.email_log;
begin
  -- Two runs at once would both count the same emails, or take the same one.
  perform pg_advisory_xact_lock(hashtext('claim_email'));
  if (select count(*) from public.email_log
      where started_at >= date_trunc('day', p_now at time zone 'UTC') at time zone 'UTC') >= 90 then
    return null;
  end if;

  for item in
    select * from public.email_log
    where (status = 'queued' or (status = 'failed' and started_at < p_now - interval '1 hour' and attempts < 5))
      and created_at > p_now - interval '7 days' and (p_report_id is null or report_id = p_report_id)
    order by created_at, id
  loop
    if private.is_email_wanted(item, p_now) then
      update public.email_log set status = 'sending', attempts = attempts + 1, started_at = p_now, error = null
      where id = item.id;
      return (
        select jsonb_build_object('id', item.id, 'kind', item.kind, 'recipient', item.recipient,
          'to_admin', item.profile_id is not null, 'project_id', p.id, 'project_name', p.name,
          'week_start', item.week_start, 'due_on', item.week_start + 6 + p.report_due_weekday,
          'report_id', r.id, 'author', e.full_name, 'late', r.late)
        from public.projects p
        left join public.weekly_reports r on r.id = item.report_id
        left join public.employees e on e.id = r.employee_id
        where p.id = item.project_id);
    end if;
    update public.email_log set status = 'skipped' where id = item.id;
  end loop;
  return null;
end
$$;

-- Everything a digest can contain. The app leaves the GitHub summary out for employees.
create function public.digest_content(p_project_id uuid, p_week_start date, p_now timestamptz default now()) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('full_name', e.full_name, 'status', w.status, 'late', r.late,
      'report_id', r.id,
      'done', r.done, 'next_steps', r.next_steps, 'blockers', r.blockers,
      'summary', a.summary) order by lower(e.full_name), e.id), '[]'::jsonb)
  from private.report_weeks(p_project_id, null, p_now) w
  join public.employees e on e.id = w.employee_id
  -- The text of a draft or a reopened report goes nowhere.
  left join public.weekly_reports r on r.id = w.report_id and r.status = 'submitted'
  left join public.report_activity a on a.report_id = r.id and a.status = 'collected'
  where w.week_start = p_week_start and w.status <> 'optional'
$$;

revoke execute on function
  private.report_weeks(uuid, uuid, timestamptz), private.is_shared_with_me(uuid),
  private.is_email_wanted(public.email_log, timestamptz),
  public.save_project(text, text, integer, smallint[], time, text, date, uuid, boolean, smallint, boolean, boolean),
  public.team_reports(), public.team_report_author(uuid),
  public.queue_report_emails(timestamptz), public.queue_submission_emails(uuid),
  public.claim_email(uuid, timestamptz), public.digest_content(uuid, date, timestamptz)
  from public, anon, authenticated;
grant execute on function
  private.is_shared_with_me(uuid),
  public.save_project(text, text, integer, smallint[], time, text, date, uuid, boolean, smallint, boolean, boolean),
  public.team_reports(), public.team_report_author(uuid)
  to authenticated;
grant execute on function
  public.queue_report_emails(timestamptz), public.queue_submission_emails(uuid),
  public.claim_email(uuid, timestamptz), public.digest_content(uuid, date, timestamptz)
  to service_role;
