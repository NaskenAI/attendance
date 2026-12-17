-- GitHub activity shown with weekly reports.

-- Repositories of a project ---------------------------------------------------

create table public.project_repositories (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  -- owner/name, as in the repository's address.
  full_name text not null check (
    full_name ~ '^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9._-]{1,100}$' and full_name !~ '/\.{1,2}$'),
  created_at timestamptz not null default now()
);
create unique index project_repositories_name_key on public.project_repositories (project_id, lower(full_name));
alter table public.project_repositories enable row level security;
revoke all on public.project_repositories from anon, authenticated;
grant select, insert (project_id, full_name), delete on public.project_repositories to authenticated;
create policy "admins read repositories" on public.project_repositories for select to authenticated
  using ((select private.is_admin()));
create policy "admins add repositories" on public.project_repositories for insert to authenticated
  with check ((select private.is_admin()));
create policy "admins remove repositories" on public.project_repositories for delete to authenticated
  using ((select private.is_admin()));

-- Every repository is read for every report, so the list stays short.
create function private.limit_repositories() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.projects where id = new.project_id for update;
  if (select count(*) from public.project_repositories where project_id = new.project_id) >= 20 then
    raise exception 'a project can have at most 20 repositories' using errcode = 'PT409';
  end if;
  return new;
end
$$;
create trigger limit_repositories before insert on public.project_repositories
  for each row execute function private.limit_repositories();

create function private.audit_repository() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    perform private.write_audit('repository.added', 'project', new.project_id, new.project_id, null,
      jsonb_build_object('full_name', new.full_name));
  else
    perform private.write_audit('repository.removed', 'project', old.project_id, old.project_id,
      jsonb_build_object('full_name', old.full_name), null);
  end if;
  return null;
end
$$;
create trigger audit_repository after insert or delete on public.project_repositories
  for each row execute function private.audit_repository();

-- GitHub accounts ---------------------------------------------------------------

-- Written only after GitHub itself has said who the person is.
create table public.github_accounts (
  employee_id uuid primary key references public.employees (id) on delete cascade,
  -- The number never changes. The username can.
  github_user_id bigint not null unique,
  login text not null check (char_length(login) between 1 and 100),
  connected_at timestamptz not null default now()
);
alter table public.github_accounts enable row level security;
revoke all on public.github_accounts from anon, authenticated;
grant select on public.github_accounts to authenticated;
create policy "employees read own github account" on public.github_accounts for select to authenticated
  using (employee_id = (select private.my_employee_id()));
create policy "admins read github accounts" on public.github_accounts for select to authenticated
  using ((select private.is_admin()));

-- For the server's secret key only: a person must not be able to claim an account.
create function public.connect_github(p_profile_id uuid, p_github_user_id bigint, p_login text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  person public.employees;
begin
  select * into person from public.employees where profile_id = p_profile_id and status = 'active';
  if not found then
    raise exception 'only an employee can connect a GitHub account' using errcode = '42501';
  end if;
  -- Someone who left and came back has a new record. The old one lets go.
  delete from public.github_accounts g using public.employees e
  where g.github_user_id = p_github_user_id and e.id = g.employee_id and e.status = 'archived';
  if exists (select 1 from public.github_accounts
             where github_user_id = p_github_user_id and employee_id <> person.id) then
    raise exception 'this GitHub account belongs to another employee' using errcode = 'PT409';
  end if;
  insert into public.github_accounts (employee_id, github_user_id, login)
  values (person.id, p_github_user_id, p_login)
  on conflict (employee_id) do update
    set github_user_id = excluded.github_user_id, login = excluded.login, connected_at = now();
  -- The secret key has no user, so the person is named here.
  insert into public.audit_log (actor_id, action, entity, entity_id, related_id, after)
  values (p_profile_id, 'github.connected', 'employee', person.id, person.project_id,
    jsonb_build_object('login', p_login));
end
$$;

-- An employee disconnects their own account. An admin can disconnect anyone's.
create function public.disconnect_github(p_employee_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  removed text;
begin
  if not private.is_admin() and p_employee_id is distinct from private.my_employee_id() then
    raise exception 'you cannot disconnect this account' using errcode = '42501';
  end if;
  delete from public.github_accounts where employee_id = p_employee_id returning login into removed;
  if found then
    perform private.write_audit('github.disconnected', 'employee', p_employee_id,
      (select project_id from public.employees where id = p_employee_id), jsonb_build_object('login', removed), null);
  end if;
end
$$;

-- What the caller's own page needs. The repository names tell them what is read.
create function public.my_github() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'employee_id', e.id,
    'login', (select login from public.github_accounts where employee_id = e.id),
    'repositories', coalesce((select jsonb_agg(full_name order by lower(full_name))
      from public.project_repositories where project_id = e.project_id), '[]'::jsonb))
  from public.employees e where e.id = private.my_employee_id()
$$;

-- Snapshots ---------------------------------------------------------------------

create type public.activity_status as enum ('collecting', 'collected', 'failed');
create table public.report_activity (
  report_id uuid primary key references public.weekly_reports (id) on delete cascade,
  status public.activity_status not null default 'collecting',
  -- Changes with every attempt, so a slow old one cannot overwrite a newer one.
  run uuid not null default gen_random_uuid(),
  started_at timestamptz not null default now(),
  retries smallint not null default 0 check (retries between 0 and 5),
  activity jsonb,
  summary jsonb,
  collected_at timestamptz,
  check (status <> 'collected' or (activity is not null and collected_at is not null))
);
alter table public.report_activity enable row level security;
revoke all on public.report_activity from anon, authenticated;
-- Read only. Nothing but the server's secret key writes here.
grant select on public.report_activity to authenticated;
grant select, insert, update on public.report_activity to service_role;
grant select, update (login) on public.github_accounts to service_role;

-- These name the owner, and do not rely on who can read the report itself.
create policy "employees read own activity" on public.report_activity for select to authenticated
  using (exists (select 1 from public.weekly_reports r
    where r.id = report_id and r.employee_id = (select private.my_employee_id())));
create policy "admins read activity" on public.report_activity for select to authenticated
  using ((select private.is_admin())
    and exists (select 1 from public.weekly_reports r where r.id = report_id and r.status <> 'draft'));

-- Starts an attempt and says what to look for. Null when there is nothing to do:
-- no submitted report, no connected account, no repositories, or one is running.
create function public.begin_activity(p_report_id uuid, p_retry boolean) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  report public.weekly_reports;
  account public.github_accounts;
  zone text;
  repositories jsonb;
  attempt public.report_activity;
begin
  select * into report from public.weekly_reports where id = p_report_id and status = 'submitted' for update;
  if not found then return null; end if;
  select * into account from public.github_accounts where employee_id = report.employee_id;
  if not found then return null; end if;
  select p.timezone, jsonb_agg(g.full_name order by lower(g.full_name)) into zone, repositories
  from public.employees e
  join public.projects p on p.id = e.project_id
  join public.project_repositories g on g.project_id = p.id
  where e.id = report.employee_id group by p.timezone;
  if repositories is null then return null; end if;

  select * into attempt from public.report_activity where report_id = p_report_id;
  -- An attempt that has run for two minutes has died.
  if p_retry and attempt.status = 'collecting' and attempt.started_at > now() - interval '2 minutes' then
    return null;
  end if;
  if p_retry and attempt.retries >= 5 then
    raise exception 'this report was retried five times' using errcode = 'PT429';
  end if;

  insert into public.report_activity as a (report_id, retries) values (p_report_id, p_retry::int)
  on conflict (report_id) do update
    set status = 'collecting', run = gen_random_uuid(), started_at = now(), retries = a.retries + p_retry::int
  returning * into attempt;
  return jsonb_build_object('run', attempt.run, 'github_user_id', account.github_user_id,
    'from', report.week_start::timestamp at time zone zone,
    'until', (report.week_start + 7)::timestamp at time zone zone,
    'repositories', repositories);
end
$$;

revoke execute on function
  public.connect_github(uuid, bigint, text), public.disconnect_github(uuid), public.my_github(),
  public.begin_activity(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.disconnect_github(uuid), public.my_github() to authenticated;
grant execute on function public.connect_github(uuid, bigint, text), public.begin_activity(uuid, boolean) to service_role;
